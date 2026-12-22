/** Names that depend on which guitar it is. */

const MODELS = [
  "James Tyler Variax JTV-59",
  "James Tyler Variax JTV-69",
  "James Tyler Variax JTV-89",
  "James Tyler Variax JTV-59",
  "James Tyler Variax JTV-89F",
  "Variax Standard",
  "Shuriken Variax SR270",
  "Shuriken Variax SR250",
];

const CLASSIC_BANKS = [
  "Custom 1", "T-Model", "Spank", "Lester", "Special", "R-Billy",
  "Chime", "Semi", "Jazzbox", "Acoustic", "Reso", "Custom 2",
];
const SHURIKEN_BANKS = [
  "User I", "User II", "User III", "User IV", "Shuriken", "T-Model",
  "Spank", "Lester", "Acoustic", "Jazz", "World", "Twang",
];

export function modelName(type: number | null): string {
  if (type === null) return "Variax (type not reported)";
  return MODELS[type] ?? `Variax (unknown type ${type})`;
}

/** Labels around the model knob, in knob order. */
export function bankNames(type: number | null): string[] {
  return type === 6 || type === 7 ? SHURIKEN_BANKS : CLASSIC_BANKS;
}

/** Each bank is stored from pickup position 5 (neck) to 1 (bridge). */
export function slotPosition(slot: number): { bank: number; pickup: number } {
  return { bank: Math.floor(slot / 5), pickup: 5 - (slot % 5) };
}

const NOTES = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const STANDARD = [4, 9, 2, 7, 11, 4]; // E A D G B E

/** The note a string sounds, or the nearest one. Strings count from low E. */
export function noteName(string: number, semitones: number): string {
  return NOTES[(((STANDARD[string]! + Math.round(semitones)) % 12) + 12) % 12]!;
}

/** "D A D G B E", or semitones when a string sits between notes. */
export function formatTuning(semitones: number[]): string {
  if (semitones.every(Number.isInteger)) {
    return semitones.map((s, i) => noteName(i, s)).join(" ");
  }
  return semitones.map((s) => (s > 0 ? `+${s}` : `${s}`)).join(" ");
}
