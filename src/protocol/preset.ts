/** Reading a stored preset: 1,092 little-endian 24-bit words. */
import { wordsToText } from "./bytes";
import { PRESET_BYTES, pitchWordsToSemitones } from "./messages";

const WORDS = PRESET_BYTES / 3;

/** Word positions. docs/PROTOCOL.md describes them. Per-string groups start at the high E string. */
export const WORD = {
  flags: 1,
  tone: 36,
  shift: 680,
  filters: 686,
  shiftDry: 752,
  shiftWet: 758,
  /** Four words the guitar fills in with its own version when it stores a preset. */
  versionStamp: 767,
  pickupLevel: 771,
  name: 851,
  volume: 875,
  pickupCode: 905,
  pickupBlocks: 911,
  pickupsOn: 998,
  wiring: 999,
  volumeResistance: 1000,
  volumeTaper: 1001,
  toneResistance: 1002,
  toneCapacitance: 1003,
  polarity: 1005,
  /** Two-word floating point values, one for each pickup. */
  pickupPosition: 1011,
  pickupAngle: 1017,
  tuning: 1052,
  tuningOn: 1058,
  stringLevels: 1059,
  blendModel: 1066,
  blendMagnetic: 1067,
  bodyCode: 1069,
  checksum: WORDS - 1,
} as const;

/** Both bits are set when a preset uses pitch shifting, which includes 12-string sounds. */
export const PITCH_SHIFT_FLAGS = 0x080010;

export interface PresetSummary {
  name: string;
  checksumOk: boolean;
  tuningOn: boolean;
  /** Semitones from standard tuning, low E string first. */
  semitones: number[];
  pitchShift: boolean;
}

export function presetWords(data: Uint8Array): number[] {
  if (data.length !== PRESET_BYTES) throw new Error(`A preset is ${PRESET_BYTES} bytes, not ${data.length}`);
  return Array.from({ length: WORDS }, (_, i) => data[i * 3]! | (data[i * 3 + 1]! << 8) | (data[i * 3 + 2]! << 16));
}

export function presetBytes(words: readonly number[]): Uint8Array {
  return Uint8Array.from(words.flatMap((w) => [w & 0xff, (w >> 8) & 0xff, w >> 16]));
}

/** The last word is the sum of all the others, cut to 24 bits. */
export function presetChecksum(words: readonly number[]): number {
  return words.slice(0, WORD.checksum).reduce((sum, w) => (sum + w) & 0xffffff, 0);
}

export function summarizePreset(data: Uint8Array): PresetSummary {
  const words = presetWords(data);
  return {
    name: wordsToText(words.slice(WORD.name, WORD.name + 6)),
    checksumOk: presetChecksum(words) === words[WORD.checksum],
    tuningOn: words[WORD.tuningOn] !== 0,
    semitones: pitchWordsToSemitones(words.slice(WORD.tuning, WORD.tuning + 6)),
    pitchShift: (words[WORD.flags]! & PITCH_SHIFT_FLAGS) === PITCH_SHIFT_FLAGS,
  };
}

/**
 * Whether the guitar kept what it was sent. It stamps its version into every
 * preset it stores, which also changes the checksum, so those may differ.
 */
export function storedAsSent(sent: Uint8Array, stored: Uint8Array): boolean {
  const before = presetWords(sent);
  const after = presetWords(stored);
  const stamped = (i: number) => i >= WORD.versionStamp && i < WORD.versionStamp + 4;
  return (
    presetChecksum(after) === after[WORD.checksum] &&
    after.every((word, i) => word === before[i] || stamped(i) || i === WORD.checksum)
  );
}
