/** The backup file: every byte as read, plus readable labels. Restoring uses only the bytes. */
import type { GuitarContents, GuitarInfo } from "./device/guitar";
import { fromHex, toHex } from "./protocol/bytes";
import { PRESET_BYTES, PRESET_COUNT, type KnobTuning } from "./protocol/messages";
import { summarizePreset, type PresetSummary } from "./protocol/preset";

const FORMAT = "variax-backup";
const VERSION = 1;

export interface Backup {
  format: typeof FORMAT;
  version: typeof VERSION;
  createdAt: string;
  /** True when it came from the simulated guitar. */
  simulated: boolean;
  /** True once presets have been changed, so it no longer shows what was on the guitar. */
  edited?: boolean;
  guitar: { modelType: number | null; versionDigits: string };
  presets: (PresetSummary & { slot: number; data: string })[];
  knobTunings: KnobTuning[];
  /** Raw words, high E string first; null if the guitar didn't report them. */
  stringLevels: number[] | null;
}

export function createBackup(info: GuitarInfo, contents: GuitarContents, simulated: boolean, now: Date): Backup {
  return {
    format: FORMAT,
    version: VERSION,
    createdAt: now.toISOString(),
    simulated,
    guitar: { modelType: info.modelType, versionDigits: info.identity.versionDigits },
    presets: contents.presets.map((data, slot) => ({ slot, ...summarizePreset(data), data: toHex(data) })),
    knobTunings: info.tunings,
    stringLevels: contents.stringLevels,
  };
}

/** Read a backup file, recomputing the labels from the bytes instead of trusting them. */
export function parseBackup(text: string): Backup {
  let raw: Partial<Backup> | null;
  try {
    raw = JSON.parse(text) as Partial<Backup> | null;
  } catch (cause) {
    throw new Error("This file isn't a Variax backup.", { cause });
  }
  if (raw?.format !== FORMAT) throw new Error("This file isn't a Variax backup.");
  if (raw.version !== VERSION) throw new Error("This backup was made by a newer version of the app.");
  const damaged = new Error("This backup is incomplete or damaged.");
  if (raw.presets?.length !== PRESET_COUNT || !raw.guitar || !raw.createdAt || !Array.isArray(raw.knobTunings)) {
    throw damaged;
  }
  const presets = raw.presets.map(({ slot, data }, i) => {
    let bytes: Uint8Array;
    try {
      bytes = fromHex(data);
    } catch {
      throw damaged;
    }
    if (slot !== i || bytes.length !== PRESET_BYTES) throw damaged;
    return { slot, ...summarizePreset(bytes), data };
  });
  return { ...(raw as Backup), presets };
}

export function backupFilename(backup: Backup): string {
  const stamp = backup.createdAt.slice(0, 19).replace("T", "-").replaceAll(":", "");
  return `${backup.simulated ? "simulated-" : ""}variax-${stamp}${backup.edited ? "-edited" : ""}.variax-backup.json`;
}
