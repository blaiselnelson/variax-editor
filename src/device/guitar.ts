/** What the app can do with a connected guitar: identify it and read it. */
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
  type Identity,
  type KnobTuning,
} from "../protocol/messages";
import { storableSlots } from "../protocol/guard";
import { storedAsSent, summarizePreset } from "../protocol/preset";
import { Link, NoReplyError, type TrafficLog, type Transport } from "./link";

const REPLY_TIMEOUT_MS = 5000; // what Workbench HD allows
const IDENTITY_TIMEOUT_MS = 150;
const IDENTITY_TRIES = 20;
const MODEL_TIMEOUT_MS = 2000;
const TUNING_TIMEOUT_MS = 2000;

export interface GuitarInfo {
  identity: Identity;
  /** null if the guitar didn't say. */
  modelType: number | null;
  tunings: KnobTuning[];
}

export interface GuitarContents {
  presets: Uint8Array[];
  /** null if the guitar didn't say. */
  stringLevels: number[] | null;
}

async function optional<T>(reply: Promise<T>): Promise<T | null> {
  try {
    return await reply;
  } catch (error) {
    if (error instanceof NoReplyError) return null;
    throw error;
  }
}

export class Guitar {
  readonly info: GuitarInfo;
  readonly simulated: boolean;
  private readonly link: Link;
  private backedUp = false;

  private constructor(link: Link, info: GuitarInfo) {
    this.link = link;
    this.info = info;
    this.simulated = link.simulated;
  }

  static async connect(transport: Transport, log?: TrafficLog): Promise<Guitar> {
    const link = new Link(transport, log);
    try {
      const identity = await identify(link);
      await link.send(SESSION_ON);
      const modelType = await optional(link.request(modelRequest, MODEL_TIMEOUT_MS));
      const tunings: KnobTuning[] = [];
      for (let slot = 1; slot <= TUNING_SLOTS; slot++) {
        tunings.push(await link.request(tuningRequest(slot), TUNING_TIMEOUT_MS));
      }
      return new Guitar(link, { identity, modelType, tunings });
    } catch (error) {
      await link.close().catch(() => {});
      if (error instanceof NoReplyError && error.request !== identityRequest.name) {
        throw new Error(
          "The USB interface answered, but the guitar didn't. It only switches on with a 1/4\" cable in its " +
            "output jack and a charged battery. Check both, and the cable between the guitar and the interface.",
          { cause: error },
        );
      }
      throw error;
    }
  }

  /** Read every stored preset, without selecting any of them on the guitar. */
  async readAll(onPreset: (slot: number, data: Uint8Array) => void, signal: AbortSignal): Promise<GuitarContents> {
    const presets: Uint8Array[] = [];
    for (let slot = 0; slot < PRESET_COUNT; slot++) {
      let data = await this.readPreset(slot, signal);
      // A bad checksum could be a transfer error, so read it once more. If it
      // is really stored that way, keep it: the backup marks it.
      if (!summarizePreset(data).checksumOk) data = await this.readPreset(slot, signal);
      presets.push(data);
      onPreset(slot, data);
    }
    this.backedUp = presets.every((data) => summarizePreset(data).checksumOk);
    return { presets, stringLevels: await optional(this.link.request(stringLevelsRequest, REPLY_TIMEOUT_MS)) };
  }

  /** Slots that may be stored to: none until this guitar has been read completely and cleanly. */
  get storableSlots(): number[] {
    return this.backedUp ? storableSlots(this.info.modelType) : [];
  }

  /**
   * Replace a stored preset. UNTESTED on a real guitar. The guitar says yes
   * even when it stored nothing, so the slot is always read back and compared.
   */
  async storePreset(slot: number, data: Uint8Array): Promise<void> {
    const slots = this.storableSlots;
    if (!slots.includes(slot)) throw new Error("This slot can't be stored to.");
    if (!(await this.link.requestStore(loadPresetRequest(data), REPLY_TIMEOUT_MS, slots))) {
      throw new Error("The guitar refused the preset. Nothing was stored.");
    }
    try {
      await this.link.requestStore(storePresetRequest(slot), REPLY_TIMEOUT_MS, slots);
    } catch (error) {
      // It may have been stored even though the reply got lost: read it to find out.
      if (!(error instanceof NoReplyError)) throw error;
    }
    if (!storedAsSent(data, await this.readPreset(slot, new AbortController().signal))) {
      throw new Error("The guitar didn't store the preset as sent. Your backup still has the original.");
    }
  }

  close(): Promise<void> {
    return this.link.close();
  }

  private async readPreset(slot: number, signal: AbortSignal): Promise<Uint8Array> {
    const data = new Uint8Array(PRESET_BYTES);
    let offset = 0;
    for (const request of presetRequests(slot)) {
      signal.throwIfAborted();
      const chunk = await this.link.request(request, REPLY_TIMEOUT_MS);
      data.set(chunk, offset);
      offset += chunk.length;
    }
    return data;
  }
}

async function identify(link: Link): Promise<Identity> {
  // The interface can drop the first message after a connection, so repeat
  // this harmless one until it is answered.
  for (let i = 0; i < IDENTITY_TRIES; i++) {
    const identity = await optional(link.request(identityRequest, IDENTITY_TIMEOUT_MS));
    if (identity) return identity;
  }
  throw new Error("The USB interface didn't answer. Unplug it, plug it back in and try again.");
}
