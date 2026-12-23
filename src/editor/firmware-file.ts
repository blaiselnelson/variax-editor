/**
 * Reads the 60 factory presets out of Line 6's firmware file for the James
 * Tyler Variax, to bring back sounds that a guitar has lost. It only reads the
 * file: this app never sends firmware to a guitar.
 *
 * Layout from VariaxWorkbench's docs/research/firmware-jtv-dispatch.md.
 */
import type { Backup } from "../backup";
import { toHex } from "../protocol/bytes";
import { PRESET_BYTES, PRESET_COUNT } from "../protocol/messages";
import { summarizePreset } from "../protocol/preset";
import { isContainer, latin1, parseChunks, type Leaf } from "./iff";

/** James Tyler Variax and Variax Standard. */
const PRODUCT = 0x00070005;
const UNCOMPRESSED = 0;
const PRESET_REGION = 1;
/** Each preset starts a new block of the guitar's memory. */
const BLOCK = 4096;

const view = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);

export function isFirmwareFile(data: Uint8Array): boolean {
  return latin1(data.subarray(0, 4)) === "FORM" && latin1(data.subarray(8, 12)) === "L6FF";
}

/** The factory presets, in the form of a guitar's backup. */
export function factoryPresets(file: Uint8Array, now: Date): Backup {
  const unusable = new Error("No factory presets were found in this firmware file. It has to be the one for the James Tyler Variax.");
  const [root] = parseChunks(file);
  if (!isContainer(root, "L6FF")) throw unusable;
  const leaves = (id: string) => root.children.filter((chunk): chunk is Leaf => chunk.id === id && !isContainer(chunk)).map((chunk) => chunk.data);
  const [head] = leaves("HEAD");
  const [image] = leaves("data");
  if (!head || head.length < 16 || !image) throw unusable;
  if (view(head).getUint32(8) !== PRODUCT || view(head).getUint32(12) !== UNCOMPRESSED) throw unusable;

  // Each region: type, version, place, length.
  const region = leaves("dinf").find((info) => info.length >= 16 && view(info).getUint32(0) === PRESET_REGION);
  if (!region) throw unusable;
  const start = view(region).getUint32(8);
  if (view(region).getUint32(12) < PRESET_COUNT * BLOCK || start + PRESET_COUNT * BLOCK > image.length) throw unusable;

  const presets = Array.from({ length: PRESET_COUNT }, (_, slot) => {
    const data = image.slice(start + slot * BLOCK, start + slot * BLOCK + PRESET_BYTES);
    return { slot, ...summarizePreset(data), data: toHex(data) };
  });
  if (!presets.every((preset) => preset.checksumOk)) throw unusable;
  return {
    format: "variax-backup",
    version: 1,
    createdAt: now.toISOString(),
    simulated: false,
    edited: true, // so that a saved copy doesn't pass for what was on a guitar
    guitar: { modelType: null, versionDigits: toHex(head.slice(4, 6)) },
    presets,
    knobTunings: [],
    stringLevels: null,
  };
}
