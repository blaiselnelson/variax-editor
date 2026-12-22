/** Builds Workbench HD files with made-up values, since real ones can't be included here. */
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
        int(0x03100102), int(4), int(3), int(2), int(1), float(0.5), int(1), int(5), int(6), float(-3), float(0.25),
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
