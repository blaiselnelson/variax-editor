import type { Settings } from "./settings";

/** A body or pickup that can be put into a preset. */
export interface Part {
  readonly id: number;
  readonly name: string;
}

/** One preset being edited. Immutable: every change makes a new one. */
export interface EditablePreset {
  readonly settings: Settings;
  /** null when the preset uses a part that isn't in the catalog. */
  readonly body: Part | null;
  readonly pickups: readonly (Part | null)[];
  /** Why this preset can't be edited, or null if it can. */
  readonly locked: string | null;
  withSettings(settings: Settings): EditablePreset;
  withBody(part: Part): EditablePreset;
  withPickup(position: number, part: Part): EditablePreset;
}
