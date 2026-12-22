/**
 * What may be sent to the guitar. Every outgoing message passes through here.
 * Ordinary traffic must be on an exact read-only list; storing a preset has its
 * own check, which only the storing code uses.
 * The list holds complete messages, not command numbers, because some commands both read and write
 * depending on what follows (18 00 reads the guitar type, 18 55 changes it).
 */
import { sameBytes, toHex } from "./bytes";
import {
  PRESET_BYTES,
  PRESET_COUNT,
  SESSION_ON,
  TUNING_SLOTS,
  identityRequest,
  loadPresetRequest,
  modelRequest,
  presetRequests,
  storePresetRequest,
  stringLevelsRequest,
  tuningRequest,
} from "./messages";
import { bankNames } from "./models";
import { WORD, presetChecksum, presetWords } from "./preset";

const allowed = new Set(
  [
    identityRequest.bytes,
    SESSION_ON,
    modelRequest.bytes,
    stringLevelsRequest.bytes,
    ...Array.from({ length: TUNING_SLOTS }, (_, i) => tuningRequest(i + 1).bytes),
    ...Array.from({ length: PRESET_COUNT }, (_, slot) => presetRequests(slot).map((r) => r.bytes)).flat(),
  ].map((bytes) => toHex(bytes)),
);

export function isReadOnly(message: Uint8Array): boolean {
  return allowed.has(toHex(message));
}

export function assertReadOnly(message: Uint8Array): void {
  if (!isReadOnly(message)) {
    throw new Error(`Blocked a message that is not on the read-only list: ${toHex(message, " ")}`);
  }
}

/** Slots in the Custom (or User) banks. Storing anywhere else is refused for now. */
export function storableSlots(modelType: number | null): number[] {
  if (modelType === null) return [];
  const banks = bankNames(modelType).flatMap((name, bank) => (/^(Custom|User) /.test(name) ? [bank] : []));
  return banks.flatMap((bank) => [0, 1, 2, 3, 4].map((i) => bank * 5 + i));
}

/** Allow only a whole preset with a good checksum, or storing it in one of the given slots. */
export function assertStore(message: Uint8Array, slots: readonly number[]): void {
  if (slots.some((slot) => sameBytes(message, storePresetRequest(slot).bytes))) return;
  if (message.length === 20 + PRESET_BYTES * 2) {
    const data = Uint8Array.from({ length: PRESET_BYTES }, (_, i) => message[19 + i * 2]! | (message[20 + i * 2]! << 4));
    const words = presetWords(data);
    if (sameBytes(message, loadPresetRequest(data).bytes) && presetChecksum(words) === words[WORD.checksum]) return;
  }
  throw new Error(`Blocked a message that doesn't store a valid preset: ${toHex(message.slice(0, 20), " ")}`);
}
