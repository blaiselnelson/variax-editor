/**
 * The read-only guarantee. Every outgoing message passes through here, and
 * only messages on this exact list get out. The list is written as complete
 * messages, not command numbers, because some commands both read and write
 * depending on what follows (18 00 reads the guitar type, 18 55 changes it).
 */
import { toHex } from "./bytes";
import {
  PRESET_COUNT,
  SESSION_ON,
  TUNING_SLOTS,
  identityRequest,
  modelRequest,
  presetRequests,
  stringLevelsRequest,
  tuningRequest,
} from "./messages";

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
