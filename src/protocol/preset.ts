/** Reading a stored preset: 1,092 little-endian 24-bit words. */
import { wordsToText } from "./bytes";
import { PRESET_BYTES, pitchWordsToSemitones } from "./messages";

const WORDS = PRESET_BYTES / 3;

/** Word positions. docs/PROTOCOL.md has the wider map. */
export const WORD = {
  flags: 1,
  name: 851,
  tuning: 1052,
  tuningOn: 1058,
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

/** The last word is the sum of all the others, cut to 24 bits. */
export function presetChecksum(words: number[]): number {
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
