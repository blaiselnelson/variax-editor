/**
 * The sound data of bodies and pickups. It comes from the user's own guitar, or
 * from their copy of Workbench HD (WB2Base.ast). It belongs to Line 6, so it
 * stays on their computer and is never part of this project.
 */
import { PITCH_SHIFT_FLAGS, WORD } from "../protocol/preset";
import { BODIES, PICKUPS, type PartName } from "./catalog";
import { isContainer, latin1, parseChunks, type Leaf } from "./iff";
import type { GuitarPart, GuitarPreset } from "./guitar-preset";
import { PITCH_FILTERS } from "./pitch-filters";

const BODY_WORDS = 1092;
const PICKUP_WORDS = 30;
const MODEL_HEADER = 16;
const DAMAGED = "This Workbench HD sound file is damaged or from an unknown version.";

/** What the file has about each body and pickup, by Workbench HD number and then by kind of data. */
export function modelRecords(file: Uint8Array): Map<number, Map<string, Uint8Array>> {
  const [root] = parseChunks(file, { padded: false });
  if (!isContainer(root, "WB2A")) throw new Error(DAMAGED);
  const records = new Map<number, Map<string, Uint8Array>>();
  for (const record of root.children) {
    if (!isContainer(record, "MDEF")) continue;
    const parts = new Map(record.children.filter((c): c is Leaf => !isContainer(c)).map((c) => [c.id, c.data]));
    const info = parts.get("MINF");
    if (info && info.length >= 4) records.set(new DataView(info.buffer, info.byteOffset).getUint32(0), parts);
  }
  return records;
}

/** The sound data of each body and pickup, by Workbench HD number. */
function readModels(file: Uint8Array): Map<number, number[]> {
  const models = new Map<number, number[]>();
  for (const [id, parts] of modelRecords(file)) {
    const model = parts.get("MDAT");
    if (!model || model.length < MODEL_HEADER) continue;
    const packed = model[8] !== 0 || model[9] !== 0; // encrypted or compressed: never seen
    if (packed) continue;
    const view = new DataView(model.buffer, model.byteOffset + MODEL_HEADER, model.length - MODEL_HEADER);
    const words = Array.from({ length: Math.floor(view.byteLength / 4) }, (_, i) => view.getUint32(i * 4, true));
    models.set(id, words);
  }
  return models;
}

/** Bodies and pickups with their sound data: what new presets can be built from. */
export interface Sounds {
  readonly bodies: readonly GuitarPart[];
  readonly pickups: readonly GuitarPart[];
}

/** Where both have a part, the one from `more` wins. */
export function mergeSounds(sounds: Sounds | null, more: Sounds): Sounds {
  const merge = (a: readonly GuitarPart[], b: readonly GuitarPart[]) => [...new Map([...a, ...b].map((part) => [part.id, part])).values()];
  return { bodies: merge(sounds?.bodies ?? [], more.bodies), pickups: merge(sounds?.pickups ?? [], more.pickups) };
}

/** The sounds inside a guitar's own presets. The factory presets hold nearly all there are. */
export function soundsOf(presets: readonly GuitarPreset[]): Sounds {
  const usable = presets.filter((preset) => !preset.locked);
  const known = (parts: readonly (GuitarPart | null)[]) => parts.filter((part) => part !== null);
  return mergeSounds(null, { bodies: known(usable.map((p) => p.body)), pickups: known(usable.flatMap((p) => p.pickups)) });
}

export class SoundLibrary implements Sounds {
  readonly bodies: readonly GuitarPart[];
  readonly pickups: readonly GuitarPart[];

  constructor(file: Uint8Array) {
    const models = readModels(file);
    // Each model carries the number the guitar knows it by, which proves that
    // the file is laid out as expected.
    const read = (part: PartName, length: number, codeAt: number): number[] => {
      const words = models.get(part.workbenchId);
      if (words?.length !== length || words[codeAt] !== part.code || words.some((w) => w > 0xffffff)) {
        throw new Error(DAMAGED);
      }
      return words;
    };
    this.bodies = BODIES.map((part) => {
      const words = read(part, BODY_WORDS, WORD.bodyCode);
      // 12-string bodies have their own filters. Workbench HD fills in the rest.
      if ((words[WORD.flags]! & PITCH_SHIFT_FLAGS) !== PITCH_SHIFT_FLAGS) {
        words.splice(WORD.filters, PITCH_FILTERS.length, ...PITCH_FILTERS);
      }
      return { id: part.code, name: part.name, words, position: 0 };
    });
    this.pickups = PICKUPS.map((part) => {
      const [code, ...block] = read(part, PICKUP_WORDS, 0);
      const words = Array<number>(BODY_WORDS).fill(0);
      words[WORD.pickupCode] = code!;
      words.splice(WORD.pickupBlocks, block.length, ...block);
      return { id: part.code, name: part.name, words, position: 0 };
    });
  }

  static recognises(data: Uint8Array): boolean {
    return latin1(data.subarray(0, 4)) === "FORM" && latin1(data.subarray(8, 12)) === "WB2A";
  }
}
