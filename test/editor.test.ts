import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createBackup, parseBackup, type Backup } from "../src/backup";
import { SimulatedGuitar, simulatedPreset } from "../src/device/simulator";
import { Guitar } from "../src/device/guitar";
import { BODIES, PICKUPS } from "../src/editor/catalog";
import { EditorDocument } from "../src/editor/document";
import { GuitarPreset } from "../src/editor/guitar-preset";
import { PITCH_FILTERS } from "../src/editor/pitch-filters";
import { TWELVE_STRING, type Settings } from "../src/editor/settings";
import { WorkbenchFile } from "../src/editor/workbench-preset";
import { fromHex } from "../src/protocol/bytes";
import { WORD, presetChecksum, presetWords } from "../src/protocol/preset";
import { bankFile, bundleFile, chunk, presetFile } from "./workbench-fixture";

const guitarPreset = (slot = 12) => GuitarPreset.fromBytes(simulatedPreset(slot));
const words = (preset: GuitarPreset) => presetWords(preset.toBytes());

/** Which words an edit changed, not counting the checksum. */
function changedWords(before: GuitarPreset, after: GuitarPreset): number[] {
  const old = words(before);
  return words(after).flatMap((w, i) => (w !== old[i] && i !== WORD.checksum ? [i] : []));
}
function edit(changes: Partial<Settings>, preset = guitarPreset()): GuitarPreset {
  return preset.withSettings({ ...preset.settings, ...changes });
}

async function simulatedBackup(): Promise<Backup> {
  const guitar = await Guitar.connect(new SimulatedGuitar());
  const contents = await guitar.readAll(() => {}, new AbortController().signal);
  return createBackup(guitar.info, contents, true, new Date("2026-12-22T18:00:00Z"));
}

describe("the captured pitch filters", () => {
  it("are the ones built into Workbench HD", () => {
    // VariaxWorkbench hashed these 60 words in the application itself; ours come
    // from a USB capture of a real guitar. Matching ties the two sources together.
    const bytes = Buffer.alloc(240);
    PITCH_FILTERS.slice(6).forEach((w, i) => bytes.writeUInt32LE(w, i * 4));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(
      "e5c99aa2410b6deaf959689d1344fc9a3e9b4a3ebff1c15bd2685f6d7e1c8baa",
    );
  });
});

describe("editing the guitar's format", () => {
  it("changes nothing when nothing is changed", () => {
    const preset = guitarPreset();
    expect(changedWords(preset, edit({}))).toEqual([]);
    expect(preset.toBytes()).toEqual(simulatedPreset(12));
  });

  it.each<[string, Partial<Settings>, number[]]>([
    ["volume", { volumeDb: -6 }, [875]],
    ["saved tone", { tone: 50 }, [36]],
    ["magnetic blend", { magneticBlend: 25 }, [1066, 1067]],
    ["tuning", { tuning: [-2, 0, 0, 0, 0, 0] }, [1057]],
    ["tuning switch", { tuningOn: true }, [1058]],
    ["string level", { stringLevelsDb: [0, 0, 0, 0, 0, -6] }, [1059]],
    ["shift mix", { pitchShiftMix: [30, 30, 30, 30, 30, 50] }, [752, 758]],
  ])("writes only the %s", (_name, changes, expected) => {
    const before = guitarPreset();
    const after = edit(changes);
    expect(changedWords(before, after)).toEqual(expected);
    expect(after.settings).toEqual({ ...before.settings, ...changes });
    expect(presetChecksum(words(after))).toBe(words(after)[WORD.checksum]);
  });

  // Values listed in VariaxWorkbench's docs/reference/jtv-wire-transactions.md
  it("encodes levels and pitches as Workbench HD does", () => {
    const levels = words(edit({ stringLevelsDb: [0, -1, -6, -12, -18, 0] })).slice(1059, 1065).reverse();
    expect(levels.slice(1, 5)).toEqual([0x721482, 0x4026e6, 0x2026f3, 0x101d3f]);
    const pitches = words(edit({ tuning: [-12, -1, 0, 1, 12, 0] })).slice(1052, 1058).reverse();
    expect(pitches).toEqual([0x800001, 0xf55555, 0, 0x0aaaab, 0x7fffff, 0]);
    expect(words(edit({ volumeDb: -1 }, edit({ volumeDb: -6 })))[875]).toBe(Math.round(0x721482 / 2));
  });

  it("encodes each pickup combination", () => {
    const on = (...pickups: number[]) => {
      const start = guitarPreset(0);
      return words(edit({ pickups: start.settings.pickups.map((p, i) => ({ ...p, on: pickups.includes(i + 1) })) }, start))[998];
    };
    expect([on(1), on(2), on(3), on(1, 2), on(1, 3), on(2, 3)]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(() => on()).toThrow(/one or two/);
    expect(() => on(1, 2, 3)).toThrow(/one or two/);
  });

  it("sets up a 12-string with the captured filters", () => {
    const after = edit({ pitchShiftOn: true, ...TWELVE_STRING });
    expect(after.settings.pitchShiftOn).toBe(true);
    expect(after.settings.pitchShift).toEqual(TWELVE_STRING.pitchShift);
    expect(words(after).slice(686, 752)).toEqual(PITCH_FILTERS);
    expect(words(after).slice(752, 764)).toEqual([...Array(6).fill(0x599999), ...Array(6).fill(0x266666)]);
  });

  it("refuses values the guitar can't hold", () => {
    expect(() => edit({ name: "" })).toThrow(/1 to 18/);
    expect(() => edit({ name: "A name that is too long" })).toThrow(/1 to 18/);
    expect(() => edit({ volumeDb: 30 })).toThrow(/between/);
    expect(() => edit({ tuning: [-13, 0, 0, 0, 0, 0] })).toThrow(/between/);
    expect(() => edit({ pitchShift: [5, 0, 0, 0, 0, 0] })).toThrow(/semitone/);
    expect(() => edit({ volumeDb: NaN })).toThrow(/between/);
  });

  it("won't edit a damaged preset", () => {
    const data = simulatedPreset(3);
    data[50]! ^= 1;
    const damaged = GuitarPreset.fromBytes(data);
    expect(damaged.locked).toMatch(/checksum/);
    expect(() => edit({ volumeDb: -1 }, damaged)).toThrow(/checksum/);
  });

  it("swaps a body without touching the settings or pickups", () => {
    const target = edit({ tone: 40, volumeDb: -3, tuningOn: true });
    const source = guitarPreset(40);
    const after = target.withBody(source.body!);
    expect(after.body!.name).toBe(source.body!.name);
    expect(after.settings).toEqual(target.settings);
    expect(after.pickups.map((p) => p!.name)).toEqual(target.pickups.map((p) => p!.name));
    expect(words(after)[500]).toBe(words(source)[500]);
    expect(words(after).slice(905, 908)).toEqual(words(target).slice(905, 908));
    expect(words(after).slice(911, 1004)).toEqual(words(target).slice(911, 1004));
  });

  it("moves a pickup between positions", () => {
    const source = guitarPreset(40);
    const after = guitarPreset().withPickup(2, source.pickups[0]!);
    expect(after.pickups[2]!.name).toBe(source.pickups[0]!.name);
    expect(words(after).slice(969, 998)).toEqual(words(source).slice(911, 940));
    expect(changedWords(guitarPreset(), after).every((i) => i === 907 || (i >= 969 && i <= 997))).toBe(true);
  });
});

describe("Workbench HD files", () => {
  const bank = Uint8Array.from(bankFile(["One", "Two", "Three", "Four", "Five!"]));

  it("save back byte for byte when unchanged", () => {
    for (const data of [Uint8Array.from(presetFile("Odd")), bank, Uint8Array.from(bundleFile())]) {
      const file = new WorkbenchFile(data);
      expect(file.write(file.presets)).toEqual(data);
    }
  });

  it("read the settings", () => {
    const preset = new WorkbenchFile(bank).presets[1]!;
    expect(preset.body!.name).toBe("Spank");
    expect(preset.pickups.map((p) => p!.name)).toEqual([
      "Spank Single Coil Neck", "Spank Single Coil Middle", "Spank Single Coil Bridge",
    ]);
    expect(preset.settings).toMatchObject({
      name: "Two",
      volumeDb: -3,
      tone: 50,
      magneticBlend: 25,
      tuning: [-2, 0, 0, 0, -2, -2],
      pitchShiftMix: [30, 30, 30, 30, 30, 30],
    });
  });

  it("save edits, and only those", () => {
    const file = new WorkbenchFile(bank);
    const original = file.presets[1]!;
    const pickups = original.settings.pickups.with(1, { on: true, levelDb: -2 }).with(2, { on: false, levelDb: 0 });
    const changes = {
      name: "Renamed", volumeDb: -4.5, tone: null, pickups, tuning: [0, 0, 0, 0, 0, -1],
      stringLevelsDb: [0, 0, -6, 0, 0, 0], pitchShiftOn: true, ...TWELVE_STRING,
    };
    const edited = original.withSettings({ ...original.settings, ...changes });
    const saved = new WorkbenchFile(file.write(file.presets.with(1, edited)));
    expect(saved.presets[1]!.settings).toEqual({ ...original.settings, ...changes });
    expect(saved.presets[0]!.settings).toEqual(file.presets[0]!.settings);
    expect(saved.write(saved.presets.with(1, original))).toEqual(bank);
  });

  it("change bodies and pickups by number", () => {
    const [body, pickup] = [BODIES[5]!, PICKUPS[20]!];
    const edited = new WorkbenchFile(bank).presets[0]!
      .withBody({ id: body.workbenchId, name: body.name })
      .withPickup(1, { id: pickup.workbenchId, name: pickup.name });
    expect(edited.body!.name).toBe(body.name);
    expect(edited.pickups[1]!.name).toBe(pickup.name);
  });

  it("are refused when damaged", () => {
    for (let length = 0; length < bank.length; length += 37) {
      expect(() => new WorkbenchFile(bank.slice(0, length))).toThrow();
    }
    expect(() => new WorkbenchFile(Uint8Array.from(bankFile(["Only one"])))).toThrow(/missing presets/);
    expect(() => new WorkbenchFile(Uint8Array.from(chunk("FORM", [0x57, 0x42, 0x32, 0x50])))).toThrow(/missing/);
  });
});

describe("the open document", () => {
  it("undoes, redoes and tracks unsaved changes", async () => {
    const doc = EditorDocument.fromBackup(await simulatedBackup());
    const rename = (name: string) => {
      const preset = doc.presets[0]!;
      doc.replace(0, preset.withSettings({ ...preset.settings, name }));
    };
    rename("First");
    rename("Second");
    doc.undo();
    expect([doc.presets[0]!.settings.name, doc.unsaved, doc.canRedo]).toEqual(["First", true, true]);
    doc.markSaved();
    expect(doc.unsaved).toBe(false);
    doc.undo();
    expect([doc.isEdited(0), doc.unsaved]).toEqual([false, true]);
    rename("Third"); // drops the saved state from the history
    doc.undo();
    doc.redo();
    expect(doc.unsaved).toBe(true);
    doc.revert(0);
    expect(doc.isEdited(0)).toBe(false);
  });

  it("saves a backup with the edits and marks it as edited", async () => {
    const backup = await simulatedBackup();
    const doc = EditorDocument.fromBackup(backup);
    doc.replace(0, doc.presets[12]!);
    const { filename, data } = doc.save();
    expect(filename).toContain("-edited.");
    const saved = parseBackup(data as string);
    expect(saved.edited).toBe(true);
    expect(fromHex(saved.presets[0]!.data)).toEqual(simulatedPreset(12));
    expect(saved.presets.slice(1)).toEqual(backup.presets.slice(1));
  });

  it("offers only parts that the backup contains", async () => {
    const doc = EditorDocument.fromBackup(await simulatedBackup());
    expect(doc.bodies.length).toBeLessThan(BODIES.length);
    expect(doc.pickups).toHaveLength(PICKUPS.length);
  });
});
