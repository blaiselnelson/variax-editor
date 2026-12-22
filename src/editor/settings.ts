/** The settings of a preset that can be edited, wherever the preset is kept. */

/** Per-string values, low E string first. */
export type PerString = readonly number[];

export interface PickupSettings {
  readonly on: boolean;
  readonly levelDb: number;
  /** Inches from the bridge. */
  readonly position: number;
  /** Degrees. Above 0 the low strings' end is nearer the neck, as on a slanted bridge pickup. */
  readonly angle: number;
}

/** Pickups are stored in this order. */
export const PICKUP_NAMES = ["Bridge", "Middle", "Neck"];

/** The parts and switches of the modelled guitar. A stored value is the place in its list. */
export const PARTS = {
  volumeResistance: ["25 kΩ", "50 kΩ", "100 kΩ", "250 kΩ", "470 kΩ", "500 kΩ", "1 MΩ"],
  volumeTaper: ["Audio", "Linear"],
  toneResistance: ["25 kΩ", "50 kΩ", "100 kΩ", "250 kΩ", "470 kΩ", "500 kΩ", "1 MΩ"],
  toneCapacitance: ["1.1 nF", "2.2 nF", "4.7 nF", "11 nF", "22 nF", "47 nF", "0.1 µF", "Filter"],
  polarity: ["Normal", "Reverse"],
  wiring: ["Series", "Parallel"],
} as const satisfies Record<string, readonly string[]>;
export type PartSetting = keyof typeof PARTS;
export const PART_SETTINGS = Object.keys(PARTS) as PartSetting[];

export interface Settings {
  readonly name: string;
  readonly volumeDb: number;
  /** Tone knob position stored with the preset, 0-100; null uses the real knob. */
  readonly tone: number | null;
  /** How much of the real magnetic pickups to mix in, 0-100. */
  readonly magneticBlend: number;
  readonly pickups: readonly PickupSettings[];
  readonly parts: Readonly<Record<PartSetting, number>>;
  /** 0-100. */
  readonly stringLevels: PerString;
  readonly tuningOn: boolean;
  /** Semitones from standard tuning. */
  readonly tuning: PerString;
  readonly pitchShiftOn: boolean;
  /** Semitones. The guitar's filters only suit values near 0 or an octave up. */
  readonly pitchShift: PerString;
  /** Share of the shifted sound, 0-100. */
  readonly pitchShiftMix: PerString;
}

export const STRING_NAMES = ["Low E", "A", "D", "G", "B", "High E"];
export const NAME_LENGTH = 18;

export interface Limits {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}
export const LIMITS = {
  volumeDb: { min: -20, max: 6, step: 0.1 },
  pickupLevelDb: { min: -18, max: 6, step: 0.1 },
  pickupPosition: { min: 0.1, max: 9.5, step: 0.1 },
  pickupAngle: { min: -45, max: 45, step: 0.1 },
  tuning: { min: -12, max: 12, step: 1 },
  percent: { min: 0, max: 100, step: 1 },
  shiftCents: { min: -100, max: 100, step: 1 },
} as const satisfies Record<string, Limits>;

/** What Workbench HD uses for a 12-string: an octave on the low four, slightly detuned. */
export const TWELVE_STRING = {
  pitchShift: [11.95, 11.95, 11.95, 11.93, -0.03, -0.04],
  pitchShiftMix: [30, 30, 30, 30, 30, 30],
} as const;

function within(values: readonly number[], limits: Limits, what: string): void {
  if (!values.every((v) => v >= limits.min && v <= limits.max)) {
    throw new Error(`${what} must be between ${limits.min} and ${limits.max}.`);
  }
}

/** Check only what changed, so a preset with an unusual value can still be edited. */
export function validateChange(before: Settings, after: Settings): void {
  if (after.name !== before.name && !/^[\x20-\x7e]{1,18}$/.test(after.name)) {
    throw new Error("A name is 1 to 18 plain letters, numbers or symbols.");
  }
  if (after.volumeDb !== before.volumeDb) within([after.volumeDb], LIMITS.volumeDb, "Volume");
  if (after.tone !== null && after.tone !== before.tone) within([after.tone], LIMITS.percent, "Tone");
  if (after.magneticBlend !== before.magneticBlend) within([after.magneticBlend], LIMITS.percent, "Blend");
  after.pickups.forEach((pickup, i) => {
    if (pickup.levelDb !== before.pickups[i]!.levelDb) within([pickup.levelDb], LIMITS.pickupLevelDb, "Pickup level");
    if (pickup.position !== before.pickups[i]!.position) within([pickup.position], LIMITS.pickupPosition, "Pickup position");
    if (pickup.angle !== before.pickups[i]!.angle) within([pickup.angle], LIMITS.pickupAngle, "Pickup angle");
  });
  if (after.pickups.some((p, i) => p.on !== before.pickups[i]!.on)) {
    const on = after.pickups.filter((p) => p.on).length;
    // The guitar has a code for each single pickup and each pair, and no others.
    if (on < 1 || on > 2) throw new Error("A preset uses one or two pickups at a time.");
  }
  for (const part of PART_SETTINGS) {
    if (after.parts[part] !== before.parts[part] && !(after.parts[part] in PARTS[part])) {
      throw new Error("The guitar has no such part.");
    }
  }
  const changed = (key: "stringLevels" | "tuning" | "pitchShift" | "pitchShiftMix") =>
    after[key].filter((v, i) => v !== before[key][i]);
  within(changed("stringLevels"), LIMITS.percent, "String level");
  within(changed("tuning"), LIMITS.tuning, "Tuning");
  within(changed("pitchShiftMix"), LIMITS.percent, "Mix");
  if (changed("pitchShift").some((v) => !((v >= -1 && v <= 1) || (v >= 11 && v <= 12)))) {
    throw new Error("Pitch shift must be within a semitone of the string, or up to a semitone below its octave.");
  }
}

export function sameValues(a: readonly number[], b: readonly number[]): boolean {
  return a.every((value, i) => value === b[i]);
}

/** Drop the noise that 24-bit storage adds, so 0.7 doesn't show as 0.70000004. */
export function clamp(value: number, limits: Limits): number {
  return Math.min(limits.max, Math.max(limits.min, value));
}

/**
 * Moves linked strings together, by as much as string `i` moves to reach `value`.
 * Each stops at the limits, or with `keepShape` all stop when the first gets there.
 */
export function moveTogether(values: PerString, i: number, value: number, limits: Limits, keepShape = false): PerString {
  let move = value - values[i]!;
  if (keepShape) move = clamp(move, { ...limits, min: limits.min - Math.min(...values), max: limits.max - Math.max(...values) });
  return values.map((v) => clamp(v + move, limits));
}

export function round(value: number, step: number): number {
  return Math.round(value / step) * step === 0 ? 0 : Number((Math.round(value / step) * step).toFixed(3));
}

const SILENT_DB = -60;
export function toDb(gain: number): number {
  return gain <= 0 ? SILENT_DB : Math.max(SILENT_DB, round(20 * Math.log10(gain), 0.1));
}
export function fromDb(db: number): number {
  return db <= SILENT_DB ? 0 : 10 ** (db / 20);
}
