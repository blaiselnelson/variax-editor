import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createBackup, parseBackup, type Backup } from "../src/backup";
import { SimulatedGuitar, simulatedPreset } from "../src/device/simulator";
import { Guitar } from "../src/device/guitar";
import { BODIES, PICKUPS } from "../src/editor/catalog";
import { EditorDocument } from "../src/editor/document";
import { GuitarPreset } from "../src/editor/guitar-preset";
import { PITCH_FILTERS } from "../src/editor/pitch-filters";
import type { Part } from "../src/editor/preset";
import { TWELVE_STRING, type Settings } from "../src/editor/settings";
import { WorkbenchFile } from "../src/editor/workbench-preset";
import { floatFromWords, floatWords, fromHex } from "../src/protocol/bytes";
import { WORD, presetChecksum, presetWords } from "../src/protocol/preset";
import { toGuitarPreset } from "../src/editor/convert";
import { SoundLibrary } from "../src/editor/sound-library";
import { factoryPresets, isFirmwareFile } from "../src/editor/firmware-file";
import { bankFile, bundleFile, chunk, firmwareFile, presetFile, soundFile } from "./workbench-fixture";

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

/** A guitar with the same preset in every slot: by default one with the Spank body. */
async function backupWithFewSounds(slot = 10): Promise<Backup> {
  const backup = await simulatedBackup();
  return { ...backup, presets: backup.presets.map((p) => ({ ...p, data: backup.presets[slot]!.data })) };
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
    ["string level", { stringLevels: [100, 100, 100, 100, 100, 50] }, [1059]],
    ["parts", { parts: { volumeResistance: 5, volumeTaper: 1, toneResistance: 6, toneCapacitance: 7, polarity: 1, wiring: 0 } }, [999, 1000, 1001, 1002, 1003, 1005]],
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
    const levels = [-1, -6, -12, -18].map((levelDb) => {
      const start = guitarPreset();
      const pickups = start.settings.pickups.with(0, { ...start.settings.pickups[0]!, levelDb });
      return words(edit({ pickups }, start))[771]!;
    });
    expect(levels).toEqual([0x721482, 0x4026e6, 0x2026f3, 0x101d3f].map((w) => Math.round(w / 16)));
    const pitches = words(edit({ tuning: [-12, -1, 0, 1, 12, 0] })).slice(1052, 1058).reverse();
    expect(pitches).toEqual([0x800001, 0xf55555, 0, 0x0aaaab, 0x7fffff, 0]);
    expect(words(edit({ volumeDb: -1 }, edit({ volumeDb: -6 })))[875]).toBe(Math.round(0x721482 / 2));
  });

  it("reads back the floating point values it writes", () => {
    for (const value of [0, 0.1, 1.5, 6.15, 9.5, 45, -0.1, -7.5, -45]) {
      const [exponent, digits] = floatWords(value);
      expect(floatFromWords(exponent, digits)).toBeCloseTo(value, 4);
    }
  });

  it("reads zero whatever its exponent", () => {
    expect(floatFromWords(0xffffff, 0)).toBe(0);
  });

  it("moves and turns one pickup without touching the others", () => {
    const start = guitarPreset();
    const pickups = start.settings.pickups.with(1, { ...start.settings.pickups[1]!, position: 3, angle: -12.5 });
    const after = edit({ pickups }, start);
    expect(changedWords(start, after).every((i) => [1013, 1014, 1019, 1020].includes(i))).toBe(true);
    expect(after.settings.pickups).toEqual(pickups);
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
    expect(() => edit({ parts: { ...guitarPreset().settings.parts, wiring: 2 } })).toThrow(/no such part/);
    const pickups = guitarPreset().settings.pickups;
    expect(() => edit({ pickups: pickups.with(0, { ...pickups[0]!, position: 12 }) })).toThrow(/position/);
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
    const pickups = original.settings.pickups.with(1, { on: true, levelDb: -2, position: 4.2, angle: -7.5 }).with(2, { ...original.settings.pickups[2]!, on: false });
    const changes = {
      name: "Renamed", volumeDb: -4.5, tone: null, pickups, tuning: [0, 0, 0, 0, 0, -1],
      stringLevels: [100, 100, 40, 100, 100, 0], parts: { ...original.settings.parts, toneCapacitance: 7, wiring: 1 }, pitchShiftOn: true, ...TWELVE_STRING,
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

  it("lists every part, and marks those the backup has no sound data for", async () => {
    const all = EditorDocument.fromBackup(await simulatedBackup());
    expect([...all.bodies, ...all.pickups].filter((p) => p.missing)).toEqual([]);
    const some = EditorDocument.fromBackup(await backupWithFewSounds());
    expect([some.bodies.length, some.pickups.length]).toEqual([BODIES.length, PICKUPS.length]);
    const available = (parts: readonly Part[]) => parts.filter((p) => !p.missing).map((p) => p.name);
    expect(available(some.bodies)).toEqual(["Spank"]);
    expect(available(some.pickups)).toEqual(["Spank Single Coil Bridge", "Spank Single Coil Middle", "Spank Single Coil Neck"]);
  });

  it("keeps a sound after its last preset is replaced, and takes more from other backups", async () => {
    const doc = EditorDocument.fromBackup(await backupWithFewSounds());
    doc.library = EditorDocument.fromBackup(await simulatedBackup()).ownSounds;
    expect([...doc.bodies, ...doc.pickups].filter((p) => p.missing)).toEqual([]);
    const banjo = doc.bodies.find((p) => p.name === "Lester's Banjo")!;
    doc.replaceAll(new Map(doc.presets.map((p, i) => [i, p.withBody(banjo)])));
    doc.library = null;
    expect(doc.bodies.find((p) => p.name === "Spank")!.missing).toBeUndefined();
  });
});

describe("the user's own Workbench HD sounds", () => {
  const library = new SoundLibrary(soundFile());
  const workbench = () => new WorkbenchFile(Uint8Array.from(bankFile(["One", "Two", "Three", "Four", "Five"])));

  it("are all found", () => {
    expect(library.bodies.map((p) => p.name)).toEqual(BODIES.map((p) => p.name));
    expect(library.pickups.map((p) => p.name)).toEqual(PICKUPS.map((p) => p.name));
  });

  it("keep a 12-string's own filters and use the standard ones for the rest", () => {
    const filters = (name: string) => library.bodies.find((p) => p.name === name)!.words.slice(686, 752);
    expect(filters("Spank")).toEqual(PITCH_FILTERS);
    expect(filters("Acoustic D12")).not.toEqual(PITCH_FILTERS);
  });

  it("are refused when the file isn't as expected", () => {
    expect(() => new SoundLibrary(soundFile().slice(0, 5000))).toThrow(/damaged/);
    expect(() => new SoundLibrary(soundFile((words) => words.slice(1)))).toThrow(/damaged/);
    expect(() => new SoundLibrary(soundFile((words, id) => (id === 0x03100105 ? words.with(1069, 7) : words)))).toThrow(/damaged/);
    expect(() => new SoundLibrary(soundFile((words) => words.with(20, 0x1000000)))).toThrow(/damaged/);
  });

  it("can be put into a backup's presets", async () => {
    const doc = EditorDocument.fromBackup(await simulatedBackup());
    doc.library = library;
    expect([doc.bodies.length, doc.pickups.length]).toEqual([24, 34]);
    expect([...doc.bodies, ...doc.pickups].some((p) => p.missing)).toBe(false);
    const sitar = library.bodies.find((p) => p.name === "Electric Sitar")!;
    const pickup = library.pickups[30]!;
    const after = doc.presets[0]!.withBody(sitar).withPickup(1, pickup) as GuitarPreset;
    expect(after.body!.name).toBe("Electric Sitar");
    expect(after.settings).toEqual(doc.presets[0]!.settings);
    expect(words(after)[500]).toBe(library.bodies.find((p) => p.id === sitar.id)!.words[500]);
    expect(words(after)[906]).toBe(pickup.id);
    expect(words(after).slice(940, 969)).toEqual(pickup.words.slice(911, 940));
  });

  it("turn a Workbench HD preset into a guitar preset", () => {
    const source = workbench().presets[1]!;
    const built = toGuitarPreset(source, library);
    expect(built.locked).toBeNull();
    expect(built.settings).toEqual(source.settings);
    expect(built.body!.name).toBe(source.body!.name);
    expect(built.pickups.map((p) => p!.name)).toEqual(source.pickups.map((p) => p!.name));
    expect(words(built).slice(999, 1004)).toEqual([0, 4, 1, 3, 5]);
    expect(words(built)[1005]).toBe(1);
    expect(words(built).slice(1011, 1013)).toEqual(floatWords(1.5));
    expect(words(built).slice(1017, 1019)).toEqual(floatWords(10));
    expect(words(built)[500]).toBe(library.bodies[2]!.words[500]);
  });

  it("encode every setting the same whether converted or edited", () => {
    const source = workbench().presets[1]!;
    const changes = { volumeDb: -7.3, tone: 33, magneticBlend: 61, tuningOn: false, tuning: [-5, 1, 0, 7, 12, -12], stringLevels: [100, 71, 50, 85, 100, 0], parts: { volumeResistance: 0, volumeTaper: 0, toneResistance: 6, toneCapacitance: 0, polarity: 0, wiring: 1 } };
    const settings = { ...source.settings, ...changes, pitchShiftOn: true, ...TWELVE_STRING };
    const edited = toGuitarPreset(source, library).withSettings(settings);
    expect(changedWords(toGuitarPreset(source.withSettings(settings), library), edited)).toEqual([]);
  });

  it("are needed to paste a Workbench HD preset, unless the guitar has them", async () => {
    const [target, source] = [EditorDocument.fromBackup(await backupWithFewSounds(0)), EditorDocument.fromWorkbenchFile("a.bnk", Uint8Array.from(bankFile(["1", "2", "3", "4", "5"])))];
    expect(() => target.adopt(source.presets[0]!, source)).toThrow(/no sound data for/);
    target.library = library;
    expect(target.adopt(source.presets[0]!, source).settings.name).toBe("1");
    expect(() => source.adopt(target.presets[0]!, target)).toThrow(/can't be turned/);
    const complete = EditorDocument.fromBackup(await simulatedBackup());
    expect(complete.adopt(source.presets[0]!, source).settings).toEqual(source.presets[0]!.settings);
  });

  it("replace the made-up ones when a demo preset goes into a real backup", async () => {
    const demo = EditorDocument.fromBackup(await simulatedBackup());
    const real = EditorDocument.fromBackup({ ...(await backupWithFewSounds()), simulated: false });
    const name = "Lester's Banjo";
    const slot = demo.presets.findIndex((p) => p.body!.name === name);
    const made = demo.presets[slot]!.withSettings({ ...demo.presets[slot]!.settings, name: "Mine", volumeDb: -3, pitchShiftOn: true, ...TWELVE_STRING });
    expect(() => real.adopt(made, demo)).toThrow(/no sound data for Lester's Banjo/);
    real.library = library;
    const pasted = real.adopt(made, demo) as GuitarPreset;
    expect(pasted.locked).toBeNull();
    expect(pasted.settings).toEqual(made.settings);
    expect([pasted.body!.name, ...pasted.pickups.map((p) => p!.name)]).toEqual([name, ...made.pickups.map((p) => p!.name)]);
    const banjo = library.bodies.find((p) => p.name === name)!;
    for (const word of [500, 200, 800, 1070]) expect(words(pasted)[word]).toBe(banjo.words[word]);
    const neck = library.pickups.find((p) => p.name === made.pickups[2]!.name)!;
    expect(words(pasted).slice(969, 998)).toEqual(neck.words.slice(911, 940));
    expect(demo.adopt(real.presets[0]!, real)).toBe(real.presets[0]);
  });
});

describe("a firmware file", () => {
  const presets = Array.from({ length: 60 }, (_, slot) => simulatedPreset(slot));

  it("brings back the sounds of a guitar whose presets were all replaced", async () => {
    const file = firmwareFile(presets);
    expect(isFirmwareFile(file)).toBe(true);
    const factory = factoryPresets(file, new Date(0));
    expect(factory.presets.map((p) => fromHex(p.data))).toEqual(presets);
    expect([factory.simulated, factory.edited, factory.guitar.versionDigits]).toEqual([false, true, "0223"]);
    const used = EditorDocument.fromBackup(await backupWithFewSounds());
    expect(used.bodies.filter((p) => !p.missing)).toHaveLength(1);
    used.library = EditorDocument.fromBackup(factory).ownSounds;
    expect([...used.bodies, ...used.pickups].filter((p) => p.missing)).toEqual([]);
  });

  it("is refused for another product, or when a preset is damaged", () => {
    expect(() => factoryPresets(firmwareFile(presets, 0x70004), new Date())).toThrow(/James Tyler/);
    expect(() => factoryPresets(firmwareFile(presets.slice(1)), new Date())).toThrow(/James Tyler/);
    expect(() => factoryPresets(firmwareFile(presets).slice(0, 9000), new Date())).toThrow();
  });
});
