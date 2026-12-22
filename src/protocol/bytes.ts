/** Number encodings the guitar uses inside SysEx, where every byte must stay below 0x80. */

/** 24-bit word as six 4-bit nibbles, least significant first. */
export function encodeWord(value: number): number[] {
  return [0, 4, 8, 12, 16, 20].map((shift) => (value >>> shift) & 0xf);
}

export function decodeWord(data: Uint8Array, offset: number): number {
  let value = 0;
  for (let i = 5; i >= 0; i--) value = (value << 4) | (data[offset + i]! & 0xf);
  return value;
}

export function signed24(word: number): number {
  return word & 0x800000 ? word - 0x1000000 : word;
}

/**
 * Undo the 8-to-7 packing: every 8 bytes on the wire hold 7 data bytes. The
 * eighth byte carries the top bits, with the first data byte's in bit 6.
 */
export function unpack7(packed: Uint8Array, length: number): Uint8Array {
  if (packed.length !== Math.ceil(length / 7) * 8) throw new Error("Packed data has the wrong length");
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    const group = Math.floor(i / 7) * 8;
    const position = i % 7;
    const high = (packed[group + 7]! >> (6 - position)) & 1;
    out[i] = packed[group + position]! | (high << 7);
  }
  return out;
}

/** Inverse of unpack7. Only the simulated guitar needs it. */
export function pack7(data: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(data.length / 7) * 8);
  data.forEach((byte, i) => {
    const group = Math.floor(i / 7) * 8;
    const position = i % 7;
    out[group + position] = byte & 0x7f;
    out[group + 7]! |= (byte >> 7) << (6 - position);
  });
  return out;
}

export function toHex(data: Uint8Array, separator = ""): string {
  return Array.from(data, (b) => b.toString(16).padStart(2, "0")).join(separator);
}

export function fromHex(hex: string): Uint8Array {
  const clean = hex.replace(/[\s:]/g, "");
  if (clean.length % 2 || /[^0-9a-f]/i.test(clean)) throw new Error("Not valid hex");
  return Uint8Array.from({ length: clean.length / 2 }, (_, i) => parseInt(clean.slice(i * 2, i * 2 + 2), 16));
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

/** Characters stored three to a word, first character in the high byte. */
export function wordsToText(words: number[]): string {
  return words
    .flatMap((w) => [(w >> 16) & 0xff, (w >> 8) & 0xff, w & 0xff])
    .map((c) => (c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : " "))
    .join("")
    .trim();
}

export function textToWords(text: string): number[] {
  const padded = text.padEnd(18).slice(0, 18);
  return Array.from({ length: 6 }, (_, i) =>
    [0, 1, 2].reduce((word, j) => (word << 8) | padded.charCodeAt(i * 3 + j), 0),
  );
}

/** The guitar's floating point: exponent word, then a 24-bit signed fraction. */
export function floatWords(value: number): [number, number] {
  const view = new DataView(new ArrayBuffer(4));
  view.setFloat32(0, value);
  const bits = view.getUint32(0);
  if ((bits & 0x7fffffff) === 0) return [0, 0];
  const digits = (bits >>> 1) & 0x3fffff;
  return [((bits >>> 23) & 0xff) + 1, bits >>> 31 ? (digits ^ 0x3fffff) | 0x800000 : digits | 0x400000];
}

export function floatFromWords(exponent: number, digits: number): number {
  const fraction = signed24(digits) / 2 ** 23;
  return fraction === 0 ? 0 : fraction * 2 ** (exponent - 127); // an absurd exponent must not turn 0 into NaN
}
