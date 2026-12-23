/**
 * Turning a Workbench HD preset into one the guitar can hold, the way Workbench
 * HD does it: take the body's data, lay the pickups over it, then write each
 * setting. Rules from VariaxWorkbench (src/families/workbench_hd/program.rs).
 */
import { floatWords, textToWords } from "../protocol/bytes";
import { PITCH_SHIFT_FLAGS, WORD, presetChecksum } from "../protocol/preset";
import { BODIES, PICKUPS, type PartName } from "./catalog";
import { GuitarPreset, PICKUP_SCALE, TONE_NOT_SAVED, VOLUME_SCALE, fraction, swapPickupCode, type GuitarPart } from "./guitar-preset";
import type { EditablePreset } from "./preset";
import type { Sounds } from "./sound-library";
import type { WorkbenchPreset } from "./workbench-preset";

/** Whole numbers copied as they are: BODY parameter, then word. */
const CONTROL_WORDS = [
  [1, WORD.volumeResistance],
  [2, WORD.volumeTaper],
  [3, WORD.toneResistance],
  [4, WORD.toneCapacitance],
  [7, WORD.polarity],
  [8, WORD.wiring],
] as const;

function withSound(parts: readonly GuitarPart[], known: { name: string; code: number } | undefined): GuitarPart {
  if (!known) throw new Error("This preset uses a body or pickup that isn't recognised.");
  const part = parts.find((p) => p.id === known.code);
  if (!part) throw new Error(`There is no sound data for ${known.name} yet. Open a backup of a guitar that uses it, then try again.`);
  return part;
}

function guitarPart(parts: readonly GuitarPart[], catalog: readonly PartName[], workbenchId: number): GuitarPart {
  return withSound(parts, catalog.find((p) => p.workbenchId === workbenchId));
}

/** The same preset with other sound data, to give one made in the demo real sounds. */
export function rebuild(preset: EditablePreset, sounds: Sounds): GuitarPreset {
  const find = (parts: readonly GuitarPart[], part: EditablePreset["body"]) => withSound(parts, part ? { name: part.name, code: part.id } : undefined);
  const words = [...find(sounds.bodies, preset.body).words];
  words[WORD.checksum] = presetChecksum(words);
  return preset.pickups
    .reduce<GuitarPreset>((built, part, i) => built.withPickup(i, find(sounds.pickups, part)), new GuitarPreset(words))
    .withSettings(preset.settings);
}

export function toGuitarPreset(preset: WorkbenchPreset, library: Sounds): GuitarPreset {
  const value = (group: string, index: number): number => {
    const number = preset.parameter(group, index);
    if (!Number.isFinite(number)) throw new Error("This preset has a setting that isn't a number.");
    return number;
  };
  const gain = (db: number, scale: number) => fraction(10 ** (db / 20) * scale);

  const words = [...guitarPart(library.bodies, BODIES, value("BODY", 0)).words];
  for (const [index, word] of CONTROL_WORDS) words[word] = value("BODY", index) & 0xffffff;
  words[WORD.tone] = (words[WORD.tone]! & ~0xff) | (Math.trunc(Math.fround(value("BODY", 5) * 255 + 0.5)) & 0xff);
  if (value("BODY", 6) === 0) words[WORD.tone]! |= 0x1ff;
  else words[WORD.tone]! &= ~TONE_NOT_SAVED;
  words[WORD.volume] = gain(value("BODY", 9), VOLUME_SCALE);
  words[WORD.blendMagnetic] = fraction(value("BODY", 10));
  words[WORD.blendModel] = fraction(1 - value("BODY", 10));

  let on = 0;
  for (const i of [0, 1, 2]) {
    const group = `PUP${i + 1}`;
    if (value(group, 1) !== 0) on |= 1 << i;
    words.splice(WORD.pickupPosition + i * 2, 2, ...floatWords(value(group, 2)));
    words.splice(WORD.pickupAngle + i * 2, 2, ...floatWords(value(group, 3)));
    words[WORD.pickupLevel + i] = gain(value(group, 4), PICKUP_SCALE);
  }
  words[WORD.pickupsOn] = swapPickupCode(on === 7 ? 6 : on); // all three isn't possible: Workbench HD drops the first

  words[WORD.tuningOn] = value("ALTT", 0) & 0xffffff;
  words[WORD.flags] = value("PIFX", 0) ? words[WORD.flags]! | PITCH_SHIFT_FLAGS : words[WORD.flags]! & ~PITCH_SHIFT_FLAGS;
  for (let string = 0; string < 6; string++) {
    words[WORD.stringLevels + string] = fraction(value("STRG", string));
    words[WORD.tuning + string] = fraction(value("ALTT", 1 + string) / 12);
    words[WORD.shift + string] = fraction(value("PIFX", 1 + string) / 12);
    words[WORD.shiftWet + string] = fraction(value("PIFX", 7 + string));
    words[WORD.shiftDry + string] = fraction(1 - value("PIFX", 7 + string));
  }
  textToWords(preset.settings.name).forEach((w, i) => (words[WORD.name + i] = w));
  words[WORD.checksum] = presetChecksum(words);

  return [0, 1, 2].reduce(
    (built, i) => built.withPickup(i, guitarPart(library.pickups, PICKUPS, value(`PUP${i + 1}`, 0))),
    new GuitarPreset(words),
  );
}
