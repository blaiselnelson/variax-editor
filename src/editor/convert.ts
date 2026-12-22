/**
 * Turning a Workbench HD preset into one the guitar can hold, the way Workbench
 * HD does it: take the body's data, lay the pickups over it, then write each
 * setting. Rules from VariaxWorkbench (src/families/workbench_hd/program.rs).
 */
import { textToWords } from "../protocol/bytes";
import { PITCH_SHIFT_FLAGS, WORD, presetChecksum } from "../protocol/preset";
import { BODIES, PICKUPS, type PartName } from "./catalog";
import { GuitarPreset, PICKUP_SCALE, TONE_NOT_SAVED, VOLUME_SCALE, fraction, swapPickupCode, type GuitarPart } from "./guitar-preset";
import type { SoundLibrary } from "./sound-library";
import type { WorkbenchPreset } from "./workbench-preset";

/** Whole numbers copied as they are: BODY parameter, then word. */
const CONTROL_WORDS = [[1, 1000], [2, 1001], [3, 1002], [4, 1003], [7, 1005], [8, 999]] as const;
const PICKUP_POSITION = 1011;
const PICKUP_ANGLE = 1017;

/** The guitar's floating point: exponent word, then a 24-bit signed fraction. */
export function floatWords(value: number): [number, number] {
  const view = new DataView(new ArrayBuffer(4));
  view.setFloat32(0, value);
  const bits = view.getUint32(0);
  if ((bits & 0x7fffffff) === 0) return [0, 0];
  const digits = (bits >>> 1) & 0x3fffff;
  return [((bits >>> 23) & 0xff) + 1, bits >>> 31 ? (digits ^ 0x3fffff) | 0x800000 : digits | 0x400000];
}

function guitarPart(parts: readonly GuitarPart[], catalog: readonly PartName[], workbenchId: number): GuitarPart {
  const code = catalog.find((p) => p.workbenchId === workbenchId)?.code;
  const part = parts.find((p) => p.id === code);
  if (!part) throw new Error("This preset uses a body or pickup that isn't recognised.");
  return part;
}

export function toGuitarPreset(preset: WorkbenchPreset, library: SoundLibrary): GuitarPreset {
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
    words.splice(PICKUP_POSITION + i * 2, 2, ...floatWords(value(group, 2)));
    words.splice(PICKUP_ANGLE + i * 2, 2, ...floatWords(value(group, 3)));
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
