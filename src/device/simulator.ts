/**
 * A stand-in guitar for tests and for trying the app without hardware. It
 * answers as docs/PROTOCOL.md describes. Its presets are made up: they hold
 * names, tunings and noise, not Line 6 sounds.
 */
import { BODIES, PICKUPS, type PartName } from "../editor/catalog";
import { PITCH_FILTERS } from "../editor/pitch-filters";
import { encodeWord, floatWords, pack7, sameBytes, textToWords, decodeWord } from "../protocol/bytes";
import { PRESET_BYTES, PRESET_COUNT, SESSION_ON, identityRequest, modelRequest, stringLevelsRequest } from "../protocol/messages";
import { bankNames, slotPosition } from "../protocol/models";
import { PITCH_SHIFT_FLAGS, WORD, presetBytes, presetChecksum, presetWords } from "../protocol/preset";
import { SysexParser } from "../protocol/sysex-parser";
import type { Transport } from "./link";

const PACKET_SIZE = 32;
const HEADER = [0xf0, 0x00, 0x01, 0x0c, 0x07, 0x05];
const TUNINGS: [string, number[]][] = [
  ["STANDARD", [0, 0, 0, 0, 0, 0]],
  ["DROP D", [-2, 0, 0, 0, 0, 0]],
  ["HALF DOWN", [-1, -1, -1, -1, -1, -1]],
  ["DROP Db", [-3, -1, -1, -1, -1, -1]],
  ["ONE DOWN", [-2, -2, -2, -2, -2, -2]],
  ["DADGAD", [-2, 0, 0, 0, -2, -2]],
  ["OPEN D", [-2, 0, 0, -1, -2, -2]],
  ["BLUES", [-2, -2, 0, 0, 0, -2]],
  ["RESO", [3, 2, 0, 0, 0, -2]],
  ["OPEN A", [0, 0, -1, -3, -2, 0]],
  ["BARITONE", [-5, -5, -5, -5, -5, -5]],
];

export interface SimulatorOptions {
  /** Pulls the cable: the interface still identifies itself, but the guitar is silent. */
  guitarOff?: boolean;
  modelType?: number;
  versionDigits?: string;
  /** Silently drop the first message, as the real interface sometimes does. */
  dropFirstMessage?: boolean;
  /** Change a preset reply before it is sent. */
  corrupt?: (slot: number, data: Uint8Array, readCount: number) => Uint8Array;
  replyDelayMs?: number;
  /** Say yes to a store without doing it, as the real guitar can. */
  ignoreStores?: boolean;
}

function pitchWords(semitones: number[]): number[] {
  return semitones.map((s) => Math.round((s * 0x800000) / 12) & 0xffffff).reverse();
}

/** Bodies and pickup pairs for each bank. Together they are all there are, so that all can be tried. */
const BANKS: readonly [bodies: readonly string[], pickups: readonly string[]][] = [
  [["Neutral Body"], ["89"]],
  [["T-Model Custom"], ["T-Model", "Wide Range Humbucker"]],
  [["Spank"], ["Spank Single Coil"]],
  [["Lester Flametop"], ["Lester", "Dogear 90"]],
  [["Special Special", "Special Bird"], ["Special 90", "Mini Humbucker"]],
  [["R-Billy G-Brand", "R-Billy Jetliner"], ["R-Billy D'Almond", "R-Billy Tron"]],
  [["Chime FullCircle", "Chime FullCircle-12"], ["Toaster"]],
  [["Semi BluesKing", "Semi Pokerface"], ["Semi Humbucker", "Semi 90"]],
  [["Jazz Seventy Five", "Jazz Super Four"], ["Jazz 90"]],
  [["Acoustic D", "Acoustic D12", "Acoustic 0", "Acoustic G12", "Acoustic J"], ["Spank Single Coil"]],
  [["Masonite Plank", "Electric Sitar", "Resonator Biscuit Bridge", "Tricone Resonator", "Lester's Banjo"], ["Lipgloss", "Sitar"]],
  [["Spank", "Lester Flametop"], ["Spank Single Coil", "Lester"]],
];
const codeOf = (catalog: readonly PartName[], name: string) => catalog.find((part) => part.name === name)!.code;

export function simulatedPreset(slot: number): Uint8Array {
  const { bank, pickup } = slotPosition(slot);
  const [bodies, pairs] = BANKS[bank]!;
  const body = bodies[slot % 5 % bodies.length]!;
  const pair = pairs[slot % 5 % pairs.length]!;
  const pickups = [`${pair} Bridge`, pair === "Toaster" ? "Toaster Middle" : "Spank Single Coil Middle", `${pair} Neck`];
  const words = Array.from({ length: PRESET_BYTES / 3 }, (_, i) => ((slot + 1) * 7919 * (i + 13)) & 0xffffff);
  words[WORD.tone] = 0x1ff;
  words.splice(WORD.filters, PITCH_FILTERS.length, ...PITCH_FILTERS);
  words.fill(0, WORD.shift, WORD.shift + 6);
  words.fill(0x599999, WORD.shiftDry, WORD.shiftDry + 6);
  words.fill(0x266666, WORD.shiftWet, WORD.shiftWet + 6);
  words.fill(0x080000, WORD.pickupLevel, WORD.pickupLevel + 3);
  words[WORD.volume] = 0x400000;
  pickups.forEach((name, i) => (words[WORD.pickupCode + i] = codeOf(PICKUPS, name)));
  words[WORD.pickupsOn] = (slot % 6) + 1;
  words.splice(WORD.wiring, 5, 1, 3, 0, 3, 5);
  words[WORD.polarity] = 0;
  [1.6, 3.8, 6.1].forEach((inches, i) => words.splice(WORD.pickupPosition + i * 2, 2, ...floatWords(inches)));
  words.fill(0, WORD.pickupAngle, WORD.pickupAngle + 6);
  words.fill(0x7fffff, WORD.stringLevels, WORD.stringLevels + 6);
  words[WORD.blendModel] = 0x7fffff;
  words[WORD.blendMagnetic] = 0;
  words[WORD.bodyCode] = codeOf(BODIES, body);
  words[WORD.flags] = body.endsWith("12") ? 0x010bef | PITCH_SHIFT_FLAGS : 0x010bef;
  textToWords(`${bankNames(0)[bank]}-${pickup}`).forEach((w, i) => (words[WORD.name + i] = w));
  const tuning = slot % 7 === 3 ? TUNINGS[1 + (slot % 10)]![1] : TUNINGS[0]![1];
  pitchWords(tuning).forEach((w, i) => (words[WORD.tuning + i] = w));
  words[WORD.tuningOn] = slot % 7 === 3 ? 1 : 0;
  words[WORD.checksum] = presetChecksum(words);
  return presetBytes(words);
}

export class SimulatedGuitar implements Transport {
  readonly simulated = true;
  /** Every message received, for tests. */
  readonly received: Uint8Array[] = [];
  private readonly options: SimulatorOptions;
  private readonly parser = new SysexParser();
  private readonly packets: Uint8Array[] = [];
  private readonly stored: Uint8Array[] = Array.from({ length: PRESET_COUNT }, (_, slot) => simulatedPreset(slot));
  private working: Uint8Array = simulatedPreset(0);
  private readonly reads = new Map<number, number>();
  private waiting: { resolve(data: Uint8Array): void; reject(error: Error): void } | null = null;
  private closed = false;

  constructor(options: SimulatorOptions = {}) {
    this.options = options;
  }

  async write(data: Uint8Array): Promise<void> {
    if (this.closed) throw new Error("The device was disconnected.");
    for (const message of this.parser.feed(data)) {
      this.received.push(message);
      if (this.options.dropFirstMessage && this.received.length === 1) continue;
      const reply = this.answer(message);
      if (reply) setTimeout(() => this.emit(reply), this.options.replyDelayMs ?? 0);
    }
  }

  read(): Promise<Uint8Array> {
    if (this.closed) return Promise.reject(new Error("The device was disconnected."));
    const packet = this.packets.shift();
    if (packet) return Promise.resolve(packet);
    return new Promise((resolve, reject) => (this.waiting = { resolve, reject }));
  }

  async close(): Promise<void> {
    this.closed = true;
    this.waiting?.reject(new Error("The device was disconnected."));
    this.waiting = null;
  }

  private emit(message: Uint8Array): void {
    for (let i = 0; i < message.length; i += PACKET_SIZE) this.packets.push(message.slice(i, i + PACKET_SIZE));
    if (this.waiting) {
      this.waiting.resolve(this.packets.shift()!);
      this.waiting = null;
    }
  }

  private answer(message: Uint8Array): Uint8Array | null {
    if (sameBytes(message, identityRequest.bytes)) {
      const digits = [...(this.options.versionDigits ?? "0223")].map((c) => c.charCodeAt(0));
      return Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 2, 0, 1, 0x0c, 7, 0, 5, 0, ...digits, 0xf7);
    }
    if (this.options.guitarOff || sameBytes(message, SESSION_ON)) return null;
    const reply = (...body: number[]) => Uint8Array.from([...HEADER, ...body, 0xf7]);
    if (sameBytes(message, modelRequest.bytes)) return reply(this.options.modelType ?? 1);
    if (sameBytes(message, stringLevelsRequest.bytes)) {
      return reply(0x57, ...Array.from({ length: 6 }, () => encodeWord(0x7fffff)).flat());
    }
    const slot = message[7]!;
    if (message[6] === 0x1b) {
      const [name, semitones] = TUNINGS[slot - 1]!;
      return reply(0x1b, slot, ...[...pitchWords(semitones), ...textToWords(name)].flatMap(encodeWord));
    }
    if (message[6] === 0x21 && slot < PRESET_COUNT) {
      const count = (this.reads.get(slot) ?? 0) + 1;
      this.reads.set(slot, count);
      let preset: Uint8Array = this.stored[slot]!.slice();
      if (this.options.corrupt) preset = this.options.corrupt(slot, preset, count);
      const data = pack7(preset.slice(decodeWord(message, 8), decodeWord(message, 14) + 1));
      return reply(...message.slice(6, 20), ...encodeWord(PRESET_BYTES), ...data);
    }
    if (message[6] === 0x43 && message.length === 20 + PRESET_BYTES * 2) {
      this.working = Uint8Array.from({ length: PRESET_BYTES }, (_, i) => message[19 + i * 2]! | (message[20 + i * 2]! << 4));
      return reply(0x71);
    }
    if (message[6] === 0x61 && slot < PRESET_COUNT) {
      if (!this.options.ignoreStores) {
        const words = presetWords(this.working);
        [0x30, 0x32, 0x32, 0x33].forEach((digit, i) => (words[WORD.versionStamp + i] = digit));
        words[WORD.checksum] = presetChecksum(words);
        this.stored[slot] = presetBytes(words);
      }
      return reply(0x71);
    }
    throw new Error("The simulated guitar was sent a message it does not know");
  }
}
