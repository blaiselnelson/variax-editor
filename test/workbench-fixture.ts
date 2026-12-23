/** Builds Workbench HD files with made-up values, since real ones can't be included here. */
import { BODIES, PICKUPS, type PartName } from "../src/editor/catalog";

const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0));
const u32 = (value: number) => [value >>> 24, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
const f32 = (value: number) => [...new Uint8Array(new DataView(new Float32Array([value]).buffer).buffer)].reverse();

export function chunk(id: string, data: number[], pad = 0): number[] {
  return [...ascii(id), ...u32(data.length), ...data, ...(data.length % 2 ? [pad] : [])];
}
const container = (id: string, type: string, ...children: number[][]) => chunk(id, [...ascii(type), ...children.flat()]);

type Value = { int: number } | { float: number };
const int = (value: number): Value => ({ int: value });
const float = (value: number): Value => ({ float: value });
const group = (type: string, values: Value[]) =>
  container(
    "LIST",
    type,
    ...values.map((v, i) =>
      chunk("PARM", [...u32(i), ...("int" in v ? [...u32(0), ...u32(v.int)] : [...u32(1), ...f32(v.float)])]),
    ),
  );
const six = (value: Value) => Array.from({ length: 6 }, () => value);

export function presetFile(name: string): number[] {
  const pickup = (id: number, on: number) => [int(id), int(on), float(1.5), float(10), float(0)];
  return container(
    "FORM",
    "WB2P",
    chunk("PINF", [...u32(3), ...u32(0x70005), ...u32(0x0200006a)]),
    container(
      "LIST",
      "PRST",
      group("PUP1", pickup(0x03110102, 1)),
      group("PUP2", pickup(0x03110103, 0)),
      group("PUP3", pickup(0x03110104, 1)),
      group("BODY", [
        int(0x03100102), int(4), int(1), int(3), int(5), float(0.5), int(1), int(1), int(0), float(-3), float(0.25),
      ]),
      group("STRG", six(float(1))),
      group("ALTT", [int(1), float(-2), float(-2), float(0), float(0), float(0), float(-2)]),
      group("PIFX", [int(0), ...six(float(0)), ...six(float(0.3))]),
      group("SYST", [int(12345)]),
      group("NEWG", [int(9)]), // unknown groups must survive
    ),
    container("LIST", "META", chunk("IXYZ", [1, 2, 3], 0x55), chunk("INAM", [...ascii(name), 0], 0x20)),
  );
}

export function bankFile(names: string[]): number[] {
  return container("FORM", "WB2K", chunk("HEAD", Array(12).fill(7)), container("LIST", "PRST", ...names.map(presetFile)));
}

export function bundleFile(): number[] {
  const banks = Array.from({ length: 12 }, (_, b) => bankFile([0, 1, 2, 3, 4].map((p) => `B${b}P${p}`)));
  return container("FORM", "WB2B", chunk("HEAD", Array(13).fill(8), 0x33), container("LIST", "BANK", ...banks));
}

/** A firmware file with the given presets where the factory ones go, after another region. */
export function firmwareFile(presets: readonly Uint8Array[], product = 0x70005): Uint8Array {
  const region = (type: number, start: number, length: number) => chunk("dinf", [type, 0, start, length].flatMap(u32));
  const memory = new Uint8Array(64 * 4096).fill(0xff);
  presets.forEach((preset, slot) => memory.set(preset, slot * 4096));
  const head = [0x10000, 0x02230000, product, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0].flatMap(u32);
  return Uint8Array.from(container("FORM", "L6FF", chunk("HEAD", head), region(0, 0, 48), region(1, 48, memory.length), chunk("data", [...Array(48).fill(1), ...memory])));
}

/** A sound file with noise for sounds. The real one doesn't pad odd-length chunks. */
export function soundFile(change: (words: number[], id: number) => number[] = (words) => words, picture: number[] = [1, 2, 3]): Uint8Array {
  const raw = (id: string, data: number[]) => [...ascii(id), ...u32(data.length), ...data];
  const record = ({ workbenchId, code, name }: PartName, length: number, codeAt: number) => {
    const words = Array.from({ length }, (_, i) => (workbenchId * (i + 3)) & 0xffffff);
    words[codeAt] = code;
    if (length > 1000) words[1] = name.includes("12") ? 0x090a1f : 0x010a0f; // word 1 marks 12-strings
    const data = change(words, workbenchId).flatMap((w) => u32(w).reverse());
    const info = raw("MINF", [...u32(workbenchId), ...ascii(name), 0]);
    const model = raw("MDAT", [...u32(data.length), ...u32(data.length), ...Array(8).fill(0), ...data]);
    return raw("LIST", [...ascii("MDEF"), ...info, ...model, ...["IMGE", "IMGP", ...(length > 1000 ? ["IMGS"] : [])].flatMap((id) => raw(id, picture))]);
  };
  const records = [...BODIES.map((p) => record(p, 1092, 1069)), ...PICKUPS.map((p) => record(p, 30, 0))];
  const about = raw("AINF", [...Array(16).fill(0), ...ascii("Test"), 0]);
  return Uint8Array.from(raw("FORM", [...ascii("WB2A"), ...about, ...records.flat()]));
}
