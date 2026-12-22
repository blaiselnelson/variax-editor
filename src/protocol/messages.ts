/**
 * The requests this version can send, and how to read their replies.
 * docs/PROTOCOL.md says where each one comes from and how well it is tested.
 */
import { decodeWord, encodeWord, signed24, unpack7, wordsToText } from "./bytes";

/** Line 6 manufacturer ID, Variax family, HD member. */
const HEADER = [0xf0, 0x00, 0x01, 0x0c, 0x07, 0x05] as const;

export const PRESET_COUNT = 60;
export const PRESET_BYTES = 3276;
export const TUNING_SLOTS = 11;
/** Workbench HD reads a preset in four equal pieces. */
const PRESET_CHUNKS = 4;
const CHUNK_BYTES = PRESET_BYTES / PRESET_CHUNKS;

/** A request, and a parser that returns null for any message that is not its reply. */
export interface Request<T> {
  readonly name: string;
  readonly bytes: Uint8Array;
  parse(message: Uint8Array): T | null;
}

export interface Identity {
  /** Four version digits as sent, e.g. "0223". */
  versionDigits: string;
  /** e.g. "2.23" */
  version: string;
}

export interface KnobTuning {
  slot: number;
  name: string;
  /** Semitones from standard tuning, low E string first. */
  semitones: number[];
}

function message(...body: number[]): Uint8Array {
  return Uint8Array.from([...HEADER, ...body, 0xf7]);
}

function isReply(msg: Uint8Array, length: number, ...body: number[]): boolean {
  return (
    msg.length === length &&
    msg[length - 1] === 0xf7 &&
    [...HEADER, ...body].every((byte, i) => msg[i] === byte)
  );
}

function words(msg: Uint8Array, offset: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => decodeWord(msg, offset + i * 6));
}

/** Pitch words are signed fractions of an octave, high E string first. */
export function pitchWordsToSemitones(pitch: number[]): number[] {
  return pitch.map((w) => Math.round(((signed24(w) * 12) / 0x800000) * 100) / 100 + 0).reverse();
}

export const identityRequest: Request<Identity> = {
  name: "identify",
  bytes: Uint8Array.of(0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7),
  parse(msg) {
    const expected = [0xf0, 0x7e, undefined, 0x06, 0x02, 0x00, 0x01, 0x0c, 0x07, 0x00, 0x05, 0x00];
    if (msg.length !== 17 || !expected.every((byte, i) => byte === undefined || msg[i] === byte)) return null;
    const versionDigits = String.fromCharCode(...msg.slice(12, 16));
    if (!/^\d{4}$/.test(versionDigits)) return null;
    return { versionDigits, version: `${Number(versionDigits.slice(0, 2))}.${versionDigits.slice(2)}` };
  },
};

/** Opens the guitar's session, as Workbench HD does on connecting. Not stored; there is no reply. */
export const SESSION_ON = message(0x2a, 0x01);

export const modelRequest: Request<number> = {
  name: "read guitar type",
  bytes: message(0x18, 0x00, 0x00),
  parse(msg) {
    // The reply doesn't echo 18, so it looks like any one-byte message. Known
    // types are 0-7; the bound keeps out notices such as 28 or 71.
    return isReply(msg, 8) && msg[6]! < 0x10 ? msg[6]! : null;
  },
};

export function tuningRequest(slot: number): Request<KnobTuning> {
  // The guitar does not check the slot number, so check it here.
  if (!Number.isInteger(slot) || slot < 1 || slot > TUNING_SLOTS) throw new RangeError(`No tuning slot ${slot}`);
  return {
    name: `read tuning ${slot}`,
    bytes: message(0x1b, slot),
    parse(msg) {
      if (!isReply(msg, 81, 0x1b, slot)) return null;
      return {
        slot,
        name: wordsToText(words(msg, 44, 6)),
        semitones: pitchWordsToSemitones(words(msg, 8, 6)),
      };
    },
  };
}

/** Guitar-wide string levels: six raw words, high E string first. */
export const stringLevelsRequest: Request<number[]> = {
  name: "read string levels",
  bytes: message(0x57),
  parse: (msg) => (isReply(msg, 44, 0x57) ? words(msg, 7, 6) : null),
};

function presetChunkRequest(slot: number, chunk: number): Request<Uint8Array> {
  const start = chunk * CHUNK_BYTES;
  const range = [...encodeWord(start), ...encodeWord(start + CHUNK_BYTES - 1)];
  const dataOffset = 26;
  const packedLength = (CHUNK_BYTES / 7) * 8;
  return {
    name: `read preset ${slot} part ${chunk + 1}`,
    bytes: message(0x21, slot, ...range),
    parse(msg) {
      // The reply repeats the slot and range, then gives the preset's full size.
      if (!isReply(msg, dataOffset + packedLength + 1, 0x21, slot, ...range)) return null;
      if (decodeWord(msg, 20) !== PRESET_BYTES) return null;
      return unpack7(msg.slice(dataOffset, dataOffset + packedLength), CHUNK_BYTES);
    },
  };
}

/** The four requests that read one stored preset, 0-59, without selecting it. */
export function presetRequests(slot: number): Request<Uint8Array>[] {
  if (!Number.isInteger(slot) || slot < 0 || slot >= PRESET_COUNT) throw new RangeError(`No preset slot ${slot}`);
  return Array.from({ length: PRESET_CHUNKS }, (_, chunk) => presetChunkRequest(slot, chunk));
}

/** Reply to a write: true for accepted, false for refused. */
function acknowledgement(msg: Uint8Array): boolean | null {
  if (isReply(msg, 8, 0x71)) return true;
  if (isReply(msg, 8, 0x66)) return false;
  return null;
}

/** Load a whole preset into the guitar's working memory. Lost when another sound is selected. */
export function loadPresetRequest(data: Uint8Array): Request<boolean> {
  if (data.length !== PRESET_BYTES) throw new RangeError("Not a whole preset");
  const nibbles = Array.from(data).flatMap((byte) => [byte & 0xf, byte >> 4]);
  return {
    name: "load preset",
    bytes: message(0x43, ...encodeWord(PRESET_BYTES / 3), ...encodeWord(0), ...nibbles),
    parse: acknowledgement,
  };
}

/** Store the working memory in a slot, replacing what was there. */
export function storePresetRequest(slot: number): Request<boolean> {
  if (!Number.isInteger(slot) || slot < 0 || slot >= PRESET_COUNT) throw new RangeError(`No preset slot ${slot}`);
  return { name: `store preset ${slot}`, bytes: message(0x61, slot), parse: acknowledgement };
}
