/** Editing a preset in the guitar's own format: 1,092 24-bit words. */
import { floatFromWords, floatWords, signed24, textToWords, wordsToText } from "../protocol/bytes";
import { PITCH_SHIFT_FLAGS, WORD, presetBytes, presetChecksum, presetWords } from "../protocol/preset";
import { BODIES, PICKUPS, type PartName } from "./catalog";
import type { EditablePreset, Part } from "./preset";
import { PART_SETTINGS, fromDb, round, sameValues, toDb, validateChange, type Settings } from "./settings";

const FULL_SCALE = 0x7fffff;
const PICKUP_POSITIONS = [0, 1, 2];
const PICKUP_BLOCK = 29;
export const TONE_NOT_SAVED = 0x100;
// 0 dB sits below full scale to leave headroom.
export const VOLUME_SCALE = 0.5;
export const PICKUP_SCALE = 0.0625;

/** Words that belong to settings or pickups. Everything else comes with the body. */
const NOT_BODY: readonly [first: number, last: number][] = [
  [WORD.shift, WORD.shift + 5],
  [WORD.shiftDry, WORD.shiftWet + 5],
  [WORD.pickupLevel, WORD.pickupLevel + 2],
  [WORD.name, WORD.name + 5],
  [WORD.volume, WORD.volume],
  [WORD.pickupCode, WORD.pickupCode + 2],
  [WORD.pickupBlocks, WORD.pickupsOn],
  [WORD.wiring, WORD.toneCapacitance],
  [WORD.polarity, WORD.polarity],
  [WORD.pickupPosition, WORD.pickupAngle + 5],
  [WORD.tuning, WORD.stringLevels + 5],
  [WORD.blendModel, WORD.blendMagnetic],
  [WORD.checksum, WORD.checksum],
];

export function fraction(value: number): number {
  // Workbench HD works in 32-bit floats; matching it gives the same last digit.
  const scaled = Math.max(-1, Math.min(1, Math.fround(value))) * FULL_SCALE;
  return (Math.sign(scaled) * Math.floor(Math.abs(scaled) + 0.5)) & 0xffffff;
}

function toFraction(word: number): number {
  return signed24(word) / FULL_SCALE;
}

/** The guitar numbers pickup choices 1, 2, 3, then pairs 1+2, 1+3, 2+3. As bits, 3 and 4 trade places. */
export function swapPickupCode(code: number): number {
  return code === 3 ? 4 : code === 4 ? 3 : code;
}

function readSettings(words: readonly number[]): Settings {
  const strings = (at: number, convert: (word: number) => number) =>
    words.slice(at, at + 6).map(convert).reverse();
  const percent = (word: number) => round(toFraction(word) * 100, 1);
  const float = (at: number) => round(floatFromWords(words[at]!, words[at + 1]!), 0.01);
  const pitch = (word: number) => round(toFraction(word) * 12, 0.01);
  const tone = words[WORD.tone]!;
  const pickupsOn = swapPickupCode(words[WORD.pickupsOn]!);
  return {
    name: wordsToText(words.slice(WORD.name, WORD.name + 6)),
    volumeDb: toDb(toFraction(words[WORD.volume]!) / VOLUME_SCALE),
    tone: tone & TONE_NOT_SAVED ? null : round(((tone & 0xff) / 255) * 100, 1),
    magneticBlend: percent(words[WORD.blendMagnetic]!),
    pickups: PICKUP_POSITIONS.map((i) => ({
      on: (pickupsOn & (1 << i)) !== 0,
      levelDb: toDb(toFraction(words[WORD.pickupLevel + i]!) / PICKUP_SCALE),
      position: float(WORD.pickupPosition + i * 2),
      angle: float(WORD.pickupAngle + i * 2),
    })),
    parts: Object.fromEntries(PART_SETTINGS.map((part) => [part, words[WORD[part]]!])) as Settings["parts"],
    stringLevels: strings(WORD.stringLevels, percent),
    tuningOn: words[WORD.tuningOn] !== 0,
    tuning: strings(WORD.tuning, pitch),
    pitchShiftOn: (words[WORD.flags]! & PITCH_SHIFT_FLAGS) === PITCH_SHIFT_FLAGS,
    pitchShift: strings(WORD.shift, pitch),
    pitchShiftMix: strings(WORD.shiftWet, percent),
  };
}

/** Write what differs between two settings, leaving every other word exactly as it was. */
function writeSettings(words: number[], before: Settings, after: Settings): void {
  const writeStrings = (at: number, values: readonly number[], convert: (value: number) => number) =>
    [...values].reverse().forEach((value, i) => (words[at + i] = fraction(convert(value))));
  const semitones = (value: number) => value / 12;

  if (after.name !== before.name) textToWords(after.name).forEach((w, i) => (words[WORD.name + i] = w));
  if (after.volumeDb !== before.volumeDb) words[WORD.volume] = fraction(fromDb(after.volumeDb) * VOLUME_SCALE);
  if (after.tone !== before.tone) {
    const position = after.tone === null ? 0x1ff : Math.floor((after.tone / 100) * 255 + 0.5);
    words[WORD.tone] = (words[WORD.tone]! & ~0x1ff) | position;
  }
  if (after.magneticBlend !== before.magneticBlend) {
    words[WORD.blendMagnetic] = fraction(after.magneticBlend / 100);
    words[WORD.blendModel] = fraction(1 - after.magneticBlend / 100);
  }
  if (after.pickups.some((p, i) => p.on !== before.pickups[i]!.on)) {
    words[WORD.pickupsOn] = swapPickupCode(after.pickups.reduce((bits, p, i) => bits | (Number(p.on) << i), 0));
  }
  after.pickups.forEach((p, i) => {
    const old = before.pickups[i]!;
    if (p.levelDb !== old.levelDb) words[WORD.pickupLevel + i] = fraction(fromDb(p.levelDb) * PICKUP_SCALE);
    if (p.position !== old.position) words.splice(WORD.pickupPosition + i * 2, 2, ...floatWords(p.position));
    if (p.angle !== old.angle) words.splice(WORD.pickupAngle + i * 2, 2, ...floatWords(p.angle));
  });
  for (const part of PART_SETTINGS) {
    if (after.parts[part] !== before.parts[part]) words[WORD[part]] = after.parts[part];
  }
  if (!sameValues(after.stringLevels, before.stringLevels)) {
    writeStrings(WORD.stringLevels, after.stringLevels, (v) => v / 100);
  }
  if (after.tuningOn !== before.tuningOn) words[WORD.tuningOn] = Number(after.tuningOn);
  if (!sameValues(after.tuning, before.tuning)) writeStrings(WORD.tuning, after.tuning, semitones);
  if (after.pitchShiftOn !== before.pitchShiftOn) {
    // The filters it needs are already there: they come with the body.
    if (after.pitchShiftOn) words[WORD.flags]! |= PITCH_SHIFT_FLAGS;
    else words[WORD.flags]! &= ~PITCH_SHIFT_FLAGS;
  }
  if (!sameValues(after.pitchShift, before.pitchShift)) writeStrings(WORD.shift, after.pitchShift, semitones);
  if (!sameValues(after.pitchShiftMix, before.pitchShiftMix)) {
    writeStrings(WORD.shiftWet, after.pitchShiftMix, (v) => v / 100);
    writeStrings(WORD.shiftDry, after.pitchShiftMix, (v) => 1 - v / 100);
  }
}

/** A part with the words that define it, from one of the user's own presets or Workbench HD. */
export interface GuitarPart extends Part {
  readonly words: readonly number[];
  /** For pickups: where in those words it sits. */
  readonly position: number;
}

function findPart(catalog: readonly PartName[], code: number): PartName | undefined {
  return catalog.find((part) => part.code === code);
}

export class GuitarPreset implements EditablePreset {
  readonly settings: Settings;
  readonly body: GuitarPart | null;
  readonly pickups: readonly (GuitarPart | null)[];
  readonly locked: string | null;
  private readonly words: readonly number[];

  constructor(words: readonly number[]) {
    this.words = words;
    this.settings = readSettings(words);
    const part = (catalog: readonly PartName[], code: number, position: number): GuitarPart | null => {
      const found = findPart(catalog, code);
      return found ? { id: found.code, name: found.name, words, position } : null;
    };
    this.body = part(BODIES, words[WORD.bodyCode]!, 0);
    this.pickups = PICKUP_POSITIONS.map((i) => part(PICKUPS, words[WORD.pickupCode + i]!, i));
    this.locked =
      presetChecksum(words) === words[WORD.checksum]
        ? null
        : "This preset failed its checksum, so it may be damaged. You can replace it, but not edit it.";
  }

  static fromBytes(data: Uint8Array): GuitarPreset {
    return new GuitarPreset(presetWords(data));
  }

  toBytes(): Uint8Array {
    return presetBytes(this.words);
  }

  withSettings(settings: Settings): GuitarPreset {
    validateChange(this.settings, settings);
    return this.change((words) => writeSettings(words, this.settings, settings));
  }

  withBody(part: Part): GuitarPreset {
    const { words: source } = part as GuitarPart;
    return this.change((words) => {
      const pitchFlags = words[WORD.flags]! & PITCH_SHIFT_FLAGS;
      const tone = words[WORD.tone]! & 0x1ff;
      source.forEach((word, i) => {
        if (!NOT_BODY.some(([first, last]) => i >= first && i <= last)) words[i] = word;
      });
      words[WORD.flags] = (words[WORD.flags]! & ~PITCH_SHIFT_FLAGS) | pitchFlags;
      words[WORD.tone] = (words[WORD.tone]! & ~0x1ff) | tone;
    });
  }

  withPickup(position: number, part: Part): GuitarPreset {
    const { words: source, position: from } = part as GuitarPart;
    return this.change((words) => {
      words[WORD.pickupCode + position] = source[WORD.pickupCode + from]!;
      for (let i = 0; i < PICKUP_BLOCK; i++) {
        words[WORD.pickupBlocks + position * PICKUP_BLOCK + i] = source[WORD.pickupBlocks + from * PICKUP_BLOCK + i]!;
      }
    });
  }

  private change(edit: (words: number[]) => void): GuitarPreset {
    if (this.locked) throw new Error(this.locked);
    const words = [...this.words];
    edit(words);
    words[WORD.checksum] = presetChecksum(words);
    return new GuitarPreset(words);
  }
}
