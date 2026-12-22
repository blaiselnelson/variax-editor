/**
 * Editing Workbench HD files. They hold numbered parameters in eight groups,
 * and refer to bodies and pickups by number instead of containing them.
 */
import { BODIES, PICKUPS, type PartName } from "./catalog";
import { isContainer, latin1, parseChunks, writeChunk, type Chunk, type Container } from "./iff";
import type { EditablePreset, Part } from "./preset";
import { PART_SETTINGS, round, sameValues, validateChange, type PartSetting, type Settings } from "./settings";

const PICKUP_GROUPS = ["PUP1", "PUP2", "PUP3"];
/** How many parameters each group must have for the preset to be complete. */
const GROUP_SIZES = { PUP1: 5, PUP2: 5, PUP3: 5, BODY: 11, STRG: 6, ALTT: 7, PIFX: 13 };
const PART_KEYS: Record<PartSetting, Key> = {
  volumeResistance: "BODY:1",
  volumeTaper: "BODY:2",
  toneResistance: "BODY:3",
  toneCapacitance: "BODY:4",
  polarity: "BODY:7",
  wiring: "BODY:8",
};
const PER_STRING = [0, 1, 2, 3, 4, 5];

type Key = `${string}:${number}`;
const INTEGER = 0;
const FLOAT = 1;

function readParameters(preset: Container): Map<Key, { type: number; value: number }> {
  const parameters = new Map<Key, { type: number; value: number }>();
  const list = preset.children.find((c) => isContainer(c, "PRST")) as Container | undefined;
  for (const group of list?.children ?? []) {
    if (!isContainer(group)) continue;
    for (const chunk of group.children) {
      if (isContainer(chunk) || chunk.id !== "PARM" || chunk.data.length !== 12) continue;
      const view = new DataView(chunk.data.buffer, chunk.data.byteOffset, 12);
      const type = view.getUint32(4);
      const value = type === FLOAT ? view.getFloat32(8) : view.getUint32(8);
      parameters.set(`${group.type}:${view.getUint32(0)}`, { type, value });
    }
  }
  return parameters;
}

function mapChildren(container: Container, change: (chunk: Chunk) => Chunk): Container {
  return { ...container, children: container.children.map(change) };
}

export class WorkbenchPreset implements EditablePreset {
  readonly settings: Settings;
  readonly body: Part | null;
  readonly pickups: readonly (Part | null)[];
  readonly locked = null;
  readonly chunk: Container;
  private readonly parameters: Map<Key, { type: number; value: number }>;

  constructor(chunk: Container) {
    this.chunk = chunk;
    this.parameters = readParameters(chunk);
    const complete = Object.entries(GROUP_SIZES).every(([group, size]) =>
      Array.from({ length: size }, (_, i) => this.parameters.has(`${group}:${i}`)).every(Boolean),
    );
    if (!complete) throw new Error("A preset in this file is missing some of its settings.");
    const number = (key: Key) => this.parameters.get(key)!.value;
    const strings = (group: string, first: number, convert: (value: number) => number) =>
      PER_STRING.map((i) => convert(number(`${group}:${first + i}`))).reverse();
    const semitones = (value: number) => round(value, 0.01);
    const percent = (value: number) => round(value * 100, 1);
    this.settings = {
      name: this.readName(),
      volumeDb: round(number("BODY:9"), 0.1),
      tone: number("BODY:6") === 0 ? null : percent(number("BODY:5")),
      magneticBlend: percent(number("BODY:10")),
      pickups: PICKUP_GROUPS.map((group) => ({
        on: number(`${group}:1`) !== 0,
        levelDb: round(number(`${group}:4`), 0.1),
        position: round(number(`${group}:2`), 0.01),
        angle: round(number(`${group}:3`), 0.01),
      })),
      parts: Object.fromEntries(PART_SETTINGS.map((part) => [part, number(PART_KEYS[part])])) as Settings["parts"],
      stringLevels: strings("STRG", 0, percent),
      tuningOn: number("ALTT:0") !== 0,
      tuning: strings("ALTT", 1, semitones),
      pitchShiftOn: number("PIFX:0") !== 0,
      pitchShift: strings("PIFX", 1, semitones),
      pitchShiftMix: strings("PIFX", 7, percent),
    };
    const part = (catalog: readonly PartName[], id: number): Part | null => {
      const found = catalog.find((p) => p.workbenchId === id);
      return found ? { id, name: found.name } : null;
    };
    this.body = part(BODIES, number("BODY:0"));
    this.pickups = PICKUP_GROUPS.map((group) => part(PICKUPS, number(`${group}:0`)));
  }

  withSettings(after: Settings): WorkbenchPreset {
    const before = this.settings;
    validateChange(before, after);
    const changes = new Map<Key, number>();
    const strings = (group: string, first: number, values: readonly number[], convert: (value: number) => number) =>
      [...values].reverse().forEach((value, i) => changes.set(`${group}:${first + i}`, convert(value)));
    const same = (value: number) => value;
    const share = (value: number) => value / 100;

    if (after.volumeDb !== before.volumeDb) changes.set("BODY:9", after.volumeDb);
    if (after.tone !== before.tone) {
      changes.set("BODY:6", after.tone === null ? 0 : 1);
      if (after.tone !== null) changes.set("BODY:5", share(after.tone));
    }
    if (after.magneticBlend !== before.magneticBlend) changes.set("BODY:10", share(after.magneticBlend));
    after.pickups.forEach((pickup, i) => {
      const [group, old] = [PICKUP_GROUPS[i]!, before.pickups[i]!];
      if (pickup.on !== old.on) changes.set(`${group}:1`, Number(pickup.on));
      if (pickup.position !== old.position) changes.set(`${group}:2`, pickup.position);
      if (pickup.angle !== old.angle) changes.set(`${group}:3`, pickup.angle);
      if (pickup.levelDb !== old.levelDb) changes.set(`${group}:4`, pickup.levelDb);
    });
    for (const part of PART_SETTINGS) {
      if (after.parts[part] !== before.parts[part]) changes.set(PART_KEYS[part], after.parts[part]);
    }
    if (!sameValues(after.stringLevels, before.stringLevels)) strings("STRG", 0, after.stringLevels, share);
    if (after.tuningOn !== before.tuningOn) changes.set("ALTT:0", Number(after.tuningOn));
    if (!sameValues(after.tuning, before.tuning)) strings("ALTT", 1, after.tuning, same);
    if (after.pitchShiftOn !== before.pitchShiftOn) changes.set("PIFX:0", Number(after.pitchShiftOn));
    if (!sameValues(after.pitchShift, before.pitchShift)) strings("PIFX", 1, after.pitchShift, same);
    if (!sameValues(after.pitchShiftMix, before.pitchShiftMix)) strings("PIFX", 7, after.pitchShiftMix, share);
    const edited = this.withParameters(changes);
    return after.name === before.name ? edited : edited.withName(after.name);
  }

  withBody(part: Part): WorkbenchPreset {
    return this.withParameters(new Map([["BODY:0", part.id]]));
  }

  withPickup(position: number, part: Part): WorkbenchPreset {
    return this.withParameters(new Map<Key, number>([[`${PICKUP_GROUPS[position]!}:0`, part.id]]));
  }

  /** A setting exactly as the file holds it. */
  parameter(group: string, index: number): number {
    return this.parameters.get(`${group}:${index}`)!.value;
  }

  private withParameters(changes: Map<Key, number>): WorkbenchPreset {
    return new WorkbenchPreset(
      mapChildren(this.chunk, (list) =>
        !isContainer(list, "PRST")
          ? list
          : mapChildren(list, (group) =>
              !isContainer(group)
                ? group
                : mapChildren(group, (chunk) => {
                    if (isContainer(chunk) || chunk.id !== "PARM" || chunk.data.length !== 12) return chunk;
                    const data = chunk.data.slice();
                    const view = new DataView(data.buffer);
                    const value = changes.get(`${group.type}:${view.getUint32(0)}`);
                    if (value === undefined) return chunk;
                    if (view.getUint32(4) === INTEGER) view.setUint32(8, value);
                    else view.setFloat32(8, value);
                    return { ...chunk, data };
                  }),
            ),
      ),
    );
  }

  private withName(name: string): WorkbenchPreset {
    const data = Uint8Array.from([...name, "\0"], (c) => c.charCodeAt(0));
    return new WorkbenchPreset(
      mapChildren(this.chunk, (list) =>
        isContainer(list, "META") ? mapChildren(list, (c) => (c.id === "INAM" ? { id: "INAM", data, pad: 0 } : c)) : list,
      ),
    );
  }

  private readName(): string {
    const meta = this.chunk.children.find((c) => isContainer(c, "META")) as Container | undefined;
    const name = meta?.children.find((c) => c.id === "INAM");
    if (!name || isContainer(name)) throw new Error("A preset in this file has no name.");
    return latin1(name.data).split("\0", 1)[0]!.trimEnd();
  }
}

const KINDS: Record<string, { extension: string; presets: number }> = {
  WB2P: { extension: "whd", presets: 1 },
  WB2K: { extension: "bnk", presets: 5 },
  WB2B: { extension: "bun", presets: 60 },
};

function presetChunks(chunk: Chunk): Container[] {
  if (!isContainer(chunk)) return [];
  return chunk.type === "WB2P" ? [chunk] : chunk.children.flatMap(presetChunks);
}

/** A preset (.whd), bank (.bnk) or bundle (.bun). */
export class WorkbenchFile {
  readonly extension: string;
  readonly presets: readonly WorkbenchPreset[];
  private readonly root: Container;

  constructor(data: Uint8Array) {
    const [root, ...rest] = parseChunks(data);
    const kind = isContainer(root) && root.id === "FORM" ? KINDS[root.type] : undefined;
    if (!kind || rest.length) throw new Error("This isn't a Workbench HD preset, bank or bundle.");
    this.root = root as Container;
    this.extension = kind.extension;
    this.presets = presetChunks(this.root).map((chunk) => new WorkbenchPreset(chunk));
    if (this.presets.length !== kind.presets) throw new Error("This Workbench HD file is missing presets.");
  }

  static recognises(data: Uint8Array): boolean {
    return latin1(data.subarray(0, 4)) === "FORM" && /^WB2[PKB]$/.test(latin1(data.subarray(8, 12)));
  }

  /** The same file with these presets in place of its own. */
  write(presets: readonly WorkbenchPreset[]): Uint8Array {
    let next = 0;
    const replace = (chunk: Chunk): Chunk => {
      if (!isContainer(chunk)) return chunk;
      return chunk.type === "WB2P" ? presets[next++]!.chunk : mapChildren(chunk, replace);
    };
    return writeChunk(replace(this.root));
  }
}
