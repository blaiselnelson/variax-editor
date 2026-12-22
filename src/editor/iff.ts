/** The chunk container Workbench HD files use, kept so that unchanged parts save back byte for byte. */

export interface Leaf {
  readonly id: string;
  readonly data: Uint8Array;
  /** The filler byte after odd-length data. */
  readonly pad: number;
}
export interface Container {
  readonly id: "FORM" | "LIST";
  readonly type: string;
  readonly children: readonly Chunk[];
}
export type Chunk = Leaf | Container;

export function isContainer(chunk: Chunk | undefined, type?: string): chunk is Container {
  return chunk !== undefined && "children" in chunk && (type === undefined || chunk.type === type);
}

const MAX_DEPTH = 12;

export function latin1(data: Uint8Array): string {
  return Array.from(data, (b) => String.fromCharCode(b)).join("");
}

/** Presets pad odd-length chunks to an even length. The sound file doesn't. */
export function parseChunks(data: Uint8Array, { padded = true, depth = 0 } = {}): Chunk[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const chunks: Chunk[] = [];
  let at = 0;
  while (at < data.length) {
    if (data.length - at < 8 || depth > MAX_DEPTH) throw new Error("This Workbench HD file is damaged.");
    const id = latin1(data.subarray(at, at + 4));
    const length = view.getUint32(at + 4);
    const start = at + 8;
    const end = start + length;
    const filler = padded ? length % 2 : 0;
    const next = end + filler;
    if (next > data.length) throw new Error("This Workbench HD file is damaged.");
    const body = data.subarray(start, end);
    if (id === "FORM" || id === "LIST") {
      if (length < 4 || filler) throw new Error("This Workbench HD file is damaged.");
      chunks.push({ id, type: latin1(body.subarray(0, 4)), children: parseChunks(body.subarray(4), { padded, depth: depth + 1 }) });
    } else {
      chunks.push({ id, data: body, pad: filler ? data[end]! : 0 });
    }
    at = next;
  }
  return chunks;
}

const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0));

export function writeChunk(chunk: Chunk): Uint8Array {
  const parts = isContainer(chunk)
    ? [Uint8Array.from(ascii(chunk.type)), ...chunk.children.map(writeChunk)]
    : [chunk.data];
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(8 + length + (length % 2));
  out.set(ascii(chunk.id));
  new DataView(out.buffer).setUint32(4, length);
  let at = 8;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  if (length % 2 && !isContainer(chunk)) out[at] = chunk.pad;
  return out;
}
