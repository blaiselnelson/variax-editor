/** Tunings to choose from: a built-in list, and the user's own, kept in this browser. */
import { LIMITS, STRING_NAMES, sameValues } from "../editor/settings";

export interface Tuning {
  readonly name: string;
  /** Semitones from standard, low E string first. */
  readonly semitones: readonly number[];
}

export const BUILT_IN_TUNINGS: readonly Tuning[] = [
  { name: "Standard", semitones: [0, 0, 0, 0, 0, 0] },
  { name: "Drop D", semitones: [-2, 0, 0, 0, 0, 0] },
  { name: "Half step down", semitones: [-1, -1, -1, -1, -1, -1] },
  { name: "Whole step down", semitones: [-2, -2, -2, -2, -2, -2] },
  { name: "Drop C", semitones: [-4, -2, -2, -2, -2, -2] },
  { name: "Baritone", semitones: [-5, -5, -5, -5, -5, -5] },
  { name: "DADGAD", semitones: [-2, 0, 0, 0, -2, -2] },
  { name: "Open D", semitones: [-2, 0, 0, -1, -2, -2] },
  { name: "Open E", semitones: [0, 2, 2, 1, 0, 0] },
  { name: "Open G", semitones: [-2, -2, 0, 0, 0, -2] },
  { name: "Open A", semitones: [0, 0, 2, 2, 2, 0] },
];

const KEY = "variax-editor-tunings";

function isTuning(value: unknown): value is Tuning {
  const { name, semitones } = (value ?? {}) as Partial<Tuning>;
  return (
    typeof name === "string" && Array.isArray(semitones) && semitones.length === STRING_NAMES.length &&
    semitones.every((s) => Number.isInteger(s) && s >= LIMITS.tuning.min && s <= LIMITS.tuning.max)
  );
}

export class SavedTunings {
  private readonly storage: () => Storage;

  /** The browser may refuse access to its storage, so ask for it only when it is needed. */
  constructor(storage: () => Storage = () => localStorage) {
    this.storage = storage;
  }

  get all(): readonly Tuning[] {
    try {
      const saved: unknown = JSON.parse(this.storage().getItem(KEY) ?? "[]");
      return Array.isArray(saved) ? saved.filter(isTuning) : [];
    } catch {
      return [];
    }
  }

  add(name: string, semitones: readonly number[]): void {
    if (!name) throw new Error("Give the tuning a name first.");
    const { all } = this;
    if ([...BUILT_IN_TUNINGS, ...all].some((t) => t.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`There is already a tuning called "${name}".`);
    }
    this.write([...all, { name, semitones }]);
  }

  remove(name: string): void {
    this.write(this.all.filter((t) => t.name !== name));
  }

  private write(tunings: readonly Tuning[]): void {
    try {
      this.storage().setItem(KEY, JSON.stringify(tunings));
    } catch {
      throw new Error("This browser doesn't let the page save tunings.");
    }
  }
}

export function findTuning(tunings: readonly Tuning[], semitones: readonly number[]): Tuning | undefined {
  return tunings.find((t) => sameValues(t.semitones, semitones));
}
