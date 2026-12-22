/**
 * The parts a preset can be built from. Presets on the guitar and Workbench HD
 * files number them differently. Table from VariaxWorkbench's
 * research/jtv-math-word-map.json; names only, no Line 6 model data.
 */
export interface PartName {
  /** Number in Workbench HD files. */
  workbenchId: number;
  /** Number inside a preset on the guitar. */
  code: number;
  name: string;
}

export const BODIES: readonly PartName[] = [
  { workbenchId: 0x03100100, code: 3000, name: "Neutral Body" },
  { workbenchId: 0x03100101, code: 1, name: "T-Model Custom" },
  { workbenchId: 0x03100102, code: 2000, name: "Spank" },
  { workbenchId: 0x03100103, code: 501, name: "Lester Flametop" },
  { workbenchId: 0x03100104, code: 901, name: "Special Bird" },
  { workbenchId: 0x03100105, code: 701, name: "Special Special" },
  { workbenchId: 0x03100106, code: 201, name: "R-Billy G-Brand" },
  { workbenchId: 0x03100107, code: 101, name: "R-Billy Jetliner" },
  { workbenchId: 0x03100108, code: 1101, name: "Chime FullCircle" },
  { workbenchId: 0x03100109, code: 1201, name: "Chime FullCircle-12" },
  { workbenchId: 0x0310010a, code: 301, name: "Semi BluesKing" },
  { workbenchId: 0x0310010b, code: 801, name: "Semi Pokerface" },
  { workbenchId: 0x0310010c, code: 401, name: "Jazz Seventy Five" },
  { workbenchId: 0x0310010d, code: 601, name: "Jazz Super Four" },
  { workbenchId: 0x0310010e, code: 10001, name: "Acoustic D" },
  { workbenchId: 0x0310010f, code: 10002, name: "Acoustic D12" },
  { workbenchId: 0x03100110, code: 10101, name: "Acoustic 0" },
  { workbenchId: 0x03100111, code: 10201, name: "Acoustic G12" },
  { workbenchId: 0x03100112, code: 10301, name: "Acoustic J" },
  { workbenchId: 0x03100113, code: 1001, name: "Masonite Plank" },
  { workbenchId: 0x03100114, code: 10401, name: "Resonator Biscuit Bridge" },
  { workbenchId: 0x03100115, code: 20001, name: "Electric Sitar" },
  { workbenchId: 0x03100116, code: 10601, name: "Lester's Banjo" },
  { workbenchId: 0x03100117, code: 10501, name: "Tricone Resonator" },
];

export const PICKUPS: readonly PartName[] = [
  { workbenchId: 0x03110100, code: 2, name: "T-Model Neck" },
  { workbenchId: 0x03110101, code: 1, name: "T-Model Bridge" },
  { workbenchId: 0x03110102, code: 1002, name: "Spank Single Coil Neck" },
  { workbenchId: 0x03110103, code: 60001, name: "Spank Single Coil Middle" },
  { workbenchId: 0x03110104, code: 1001, name: "Spank Single Coil Bridge" },
  { workbenchId: 0x03110105, code: 206, name: "Special 90 Neck" },
  { workbenchId: 0x03110106, code: 205, name: "Special 90 Bridge" },
  { workbenchId: 0x03110107, code: 208, name: "Dogear 90 Neck" },
  { workbenchId: 0x03110108, code: 207, name: "Dogear 90 Bridge" },
  { workbenchId: 0x03110109, code: 202, name: "Semi 90 Neck" },
  { workbenchId: 0x0311010a, code: 201, name: "Semi 90 Bridge" },
  { workbenchId: 0x0311010b, code: 204, name: "Jazz 90 Neck" },
  { workbenchId: 0x0311010c, code: 203, name: "Jazz 90 Bridge" },
  { workbenchId: 0x0311010d, code: 11002, name: "R-Billy Tron Neck" },
  { workbenchId: 0x0311010e, code: 11001, name: "R-Billy Tron Bridge" },
  { workbenchId: 0x0311010f, code: 102, name: "R-Billy D'Almond Neck" },
  { workbenchId: 0x03110110, code: 101, name: "R-Billy D'Almond Bridge" },
  { workbenchId: 0x03110111, code: 12102, name: "Toaster Neck" },
  { workbenchId: 0x03110112, code: 12101, name: "Toaster Bridge" },
  { workbenchId: 0x03110113, code: 302, name: "Lipgloss Neck" },
  { workbenchId: 0x03110114, code: 301, name: "Lipgloss Bridge" },
  { workbenchId: 0x03110115, code: 1052, name: "Sitar Neck" },
  { workbenchId: 0x03110116, code: 1051, name: "Sitar Bridge" },
  { workbenchId: 0x03110117, code: 12501, name: "Toaster Middle" },
  { workbenchId: 0x03118100, code: 10004, name: "Lester Neck" },
  { workbenchId: 0x03118101, code: 10003, name: "Lester Bridge" },
  { workbenchId: 0x03118102, code: 10002, name: "Semi Humbucker Neck" },
  { workbenchId: 0x03118103, code: 10001, name: "Semi Humbucker Bridge" },
  { workbenchId: 0x03118104, code: 12002, name: "Mini Humbucker Neck" },
  { workbenchId: 0x03118105, code: 12001, name: "Mini Humbucker Bridge" },
  { workbenchId: 0x03118106, code: 12701, name: "Wide Range Humbucker Bridge" },
  { workbenchId: 0x03118107, code: 11102, name: "89 Neck" },
  { workbenchId: 0x03118108, code: 11101, name: "89 Bridge" },
  { workbenchId: 0x03118109, code: 12702, name: "Wide Range Humbucker Neck" },
];

/** Places in the lists of PARTS, in settings.ts. */
export interface UsualParts {
  readonly volumeResistance: number;
  readonly volumeTaper: number;
  readonly toneResistance: number;
  readonly toneCapacitance: number;
}

const usual = (volumeResistance: number, toneResistance: number, toneCapacitance: number): UsualParts => ({
  volumeResistance, volumeTaper: 0, toneResistance, toneCapacitance,
});

/** By the start of the pickup's name. */
const USUAL_PARTS: readonly [name: string, parts: UsualParts][] = [
  ["T-Model", usual(3, 3, 4)],
  ["Wide Range", usual(3, 3, 4)],
  ["Spank", usual(3, 3, 5)],
  ["Sitar", usual(3, 3, 5)],
  ["Toaster", usual(5, 4, 5)],
  ["Lipgloss", usual(5, 5, 6)],
  ...["Dogear", "Jazz", "Lester", "Mini", "R-Billy", "Semi", "Special"].map((name) => [name, usual(5, 5, 4)] as [string, UsualParts]),
];

/** The volume and tone parts that go with a pickup, or undefined for the 89s, which no factory preset uses. */
export function usualParts(pickup: string): UsualParts | undefined {
  return USUAL_PARTS.find(([name]) => pickup.startsWith(name))?.[1];
}
