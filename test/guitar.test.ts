import { afterEach, describe, expect, it, vi } from "vitest";
import { createBackup, parseBackup, type Backup } from "../src/backup";
import { Guitar } from "../src/device/guitar";
import { Link } from "../src/device/link";
import { SimulatedGuitar, simulatedPreset } from "../src/device/simulator";
import { fromHex } from "../src/protocol/bytes";
import { GuitarPreset } from "../src/editor/guitar-preset";
import { assertStore, isReadOnly, storableSlots } from "../src/protocol/guard";
import { loadPresetRequest, storePresetRequest } from "../src/protocol/messages";
import { summarizePreset } from "../src/protocol/preset";

const never = new AbortController().signal;

async function readBackup(simulator: SimulatedGuitar): Promise<Backup> {
  const guitar = await Guitar.connect(simulator);
  const contents = await guitar.readAll(() => {}, never);
  return createBackup(guitar.info, contents, guitar.simulated, new Date("2026-12-22T18:00:00Z"));
}

afterEach(() => {
  vi.useRealTimers();
});

describe("connecting", () => {
  it("identifies the guitar and its tunings", async () => {
    const { info } = await Guitar.connect(new SimulatedGuitar({ modelType: 5 }));
    expect(info.identity.version).toBe("2.23");
    expect(info.modelType).toBe(5);
    expect(info.tunings.map((t) => t.name)).toContain("DADGAD");
  });

  it("copes with the interface dropping the first message", async () => {
    const { info } = await Guitar.connect(new SimulatedGuitar({ dropFirstMessage: true }));
    expect(info.identity.version).toBe("2.23");
  });

  it("says so when the interface answers but the guitar is off", async () => {
    vi.useFakeTimers();
    const failure = expect(Guitar.connect(new SimulatedGuitar({ guitarOff: true }))).rejects.toThrow(/guitar didn't/);
    await vi.runAllTimersAsync();
    await failure;
  });
});

describe("backing up", () => {
  it("reads all 60 presets exactly, sending only read-only messages", async () => {
    const simulator = new SimulatedGuitar();
    const backup = await readBackup(simulator);
    expect(backup.presets).toHaveLength(60);
    backup.presets.forEach((p, slot) => expect(fromHex(p.data)).toEqual(simulatedPreset(slot)));
    expect(backup.presets.every((p) => p.checksumOk)).toBe(true);
    expect(backup.presets[14]!.name).toBe("Spank-1");
    expect(simulator.received.every(isReadOnly)).toBe(true);
    expect(simulator.received.filter((m) => m[6] === 0x21)).toHaveLength(240);
  });

  const damage = (data: Uint8Array) => {
    data[100]! ^= 1;
    return data;
  };

  it("reads a preset again after a transfer error", async () => {
    const backup = await readBackup(
      new SimulatedGuitar({ corrupt: (slot, data, read) => (slot === 7 && read <= 4 ? damage(data) : data) }),
    );
    expect(backup.presets[7]!.checksumOk).toBe(true);
    expect(fromHex(backup.presets[7]!.data)).toEqual(simulatedPreset(7));
  });

  it("marks a preset that is stored with a bad checksum", async () => {
    const backup = await readBackup(new SimulatedGuitar({ corrupt: (slot, data) => (slot === 7 ? damage(data) : data) }));
    expect(backup.presets.filter((p) => !p.checksumOk).map((p) => p.slot)).toEqual([7]);
  });

  it("stops when cancelled", async () => {
    const guitar = await Guitar.connect(new SimulatedGuitar());
    const abort = new AbortController();
    const read = guitar.readAll((slot) => slot === 2 && abort.abort(), abort.signal);
    await expect(read).rejects.toThrow();
  });

  it("fails straight away when the interface is unplugged", async () => {
    const simulator = new SimulatedGuitar();
    const guitar = await Guitar.connect(simulator);
    const read = guitar.readAll((slot) => slot === 2 && void simulator.close(), never);
    await expect(read).rejects.toThrow(/disconnected/);
  });
});

describe("backup files", () => {
  it("survive a round trip", async () => {
    const backup = await readBackup(new SimulatedGuitar());
    expect(parseBackup(JSON.stringify(backup))).toEqual(backup);
    expect(backup.simulated).toBe(true);
  });

  it("are refused when damaged or foreign", async () => {
    const backup = await readBackup(new SimulatedGuitar());
    const change = (edit: (b: Backup) => void) => {
      const copy = structuredClone(backup);
      edit(copy);
      return JSON.stringify(copy);
    };
    expect(() => parseBackup("not json")).toThrow(/isn't a Variax backup/);
    expect(() => parseBackup("null")).toThrow(/isn't a Variax backup/);
    expect(() => parseBackup("{}")).toThrow(/isn't a Variax backup/);
    expect(() => parseBackup(change((b) => b.presets.pop()))).toThrow(/damaged/);
    expect(() => parseBackup(change((b) => (b.presets[3]!.data = "zz")))).toThrow(/damaged/);
    expect(() => parseBackup(change((b) => (b.presets[3]!.data = b.presets[3]!.data.slice(2))))).toThrow(/damaged/);
    expect(() => parseBackup(change((b) => ((b.version as number) = 2)))).toThrow(/newer version/);
  });
});

it("the link refuses to send a write", async () => {
  const simulator = new SimulatedGuitar();
  const link = new Link(simulator);
  await expect(link.send(fromHex("F0 00 01 0C 07 05 61 00 F7"))).rejects.toThrow(/Blocked/);
  expect(simulator.received).toHaveLength(0);
});

describe("storing a preset", () => {
  const edited = () => {
    const preset = GuitarPreset.fromBytes(simulatedPreset(20));
    return preset.withSettings({ ...preset.settings, name: "Mine" }).toBytes();
  };
  async function backedUp(options = {}) {
    const simulator = new SimulatedGuitar(options);
    const guitar = await Guitar.connect(simulator);
    await guitar.readAll(() => {}, never);
    return { simulator, guitar };
  }

  it("is refused before a complete backup", async () => {
    const simulator = new SimulatedGuitar();
    const guitar = await Guitar.connect(simulator);
    await expect(guitar.storePreset(0, edited())).rejects.toThrow(/can't be stored/);
    expect(simulator.received.every(isReadOnly)).toBe(true);
  });

  it("is refused when the backup had damaged presets or the guitar type is unknown", async () => {
    const corrupt = (slot: number, data: Uint8Array) => (slot === 7 ? data.fill(1, 0, 9) : data);
    expect((await backedUp({ corrupt })).guitar.storableSlots).toEqual([]);
    expect(storableSlots(null)).toEqual([]);
  });

  it("only reaches the Custom or User banks", async () => {
    const { guitar } = await backedUp();
    expect(guitar.storableSlots).toEqual([0, 1, 2, 3, 4, 55, 56, 57, 58, 59]);
    await expect(guitar.storePreset(5, edited())).rejects.toThrow(/can't be stored/);
    expect(storableSlots(6)).toHaveLength(20);
  });

  it("stores, and accepts the version stamp the guitar adds", async () => {
    const { guitar, simulator } = await backedUp();
    await guitar.storePreset(56, edited());
    const writes = simulator.received.filter((m) => !isReadOnly(m));
    expect(writes.map((m) => [m[6], m.length])).toEqual([[0x43, 6572], [0x61, 9]]);
    const { presets } = await guitar.readAll(() => {}, never);
    expect(summarizePreset(presets[56]!)).toMatchObject({ name: "Mine", checksumOk: true });
    expect(presets[55]).toEqual(simulatedPreset(55));
  });

  it("notices when the guitar says yes but stores nothing", async () => {
    const { guitar } = await backedUp({ ignoreStores: true });
    await expect(guitar.storePreset(56, edited())).rejects.toThrow(/didn't store/);
  });

  it("only allows whole, valid presets", () => {
    const slots = [0];
    const good = loadPresetRequest(edited()).bytes;
    expect(() => assertStore(good, slots)).not.toThrow();
    expect(() => assertStore(good.with(500, good[500]! ^ 1), slots)).toThrow(/Blocked/);
    expect(() => assertStore(good.with(14, 1), slots)).toThrow(/Blocked/); // another address
    expect(() => assertStore(storePresetRequest(1).bytes, slots)).toThrow(/Blocked/);
    expect(() => assertStore(fromHex("F0 00 01 0C 07 05 56 F7"), slots)).toThrow(/Blocked/);
  });
});
