import { describe, expect, it } from "vitest";
import { Labels } from "../src/app/labels";
import type { Texts } from "../src/app/storage";
import { SavedTunings, findTuning, BUILT_IN_TUNINGS } from "../src/app/tunings";
import { PICKUPS, usualParts } from "../src/editor/catalog";
import { EditorDocument } from "../src/editor/document";
import { LIMITS, PARTS, moveTogether } from "../src/editor/settings";
import { bankFile, bundleFile, presetFile } from "./workbench-fixture";

const open = (data: number[]) => EditorDocument.fromWorkbenchFile("a", Uint8Array.from(data));

describe("linked strings", () => {
  it("move by the same amount, and stop at the limits one by one", () => {
    expect(moveTogether([100, 80, 50, 10, 0, 100], 1, 60, LIMITS.percent)).toEqual([80, 60, 30, 0, 0, 80]);
  });

  it("keep a tuning's intervals by stopping together", () => {
    expect(moveTogether([-2, 0, 0, 0, -2, -2], 1, 3, LIMITS.tuning, true)).toEqual([1, 3, 3, 3, 1, 1]);
    expect(moveTogether([-2, 0, 0, 0, -2, -2], 1, -12, LIMITS.tuning, true)).toEqual([-12, -10, -10, -10, -12, -12]);
  });
});

describe("a linked bank", () => {
  it("holds the five presets of one model knob position", () => {
    expect(open(bundleFile()).bankOf(12)).toEqual([10, 11, 12, 13, 14]);
    expect(open(bankFile(["1", "2", "3", "4", "5"])).bankOf(4)).toEqual([0, 1, 2, 3, 4]);
    expect(open(presetFile("One")).bankOf(0)).toEqual([0]);
  });

  it("changes in one step, which one undo takes back", () => {
    const doc = open(bundleFile());
    const before = doc.presets;
    doc.replaceAll(new Map(doc.bankOf(7).map((i) => [i, before[i]!.withSettings({ ...before[i]!.settings, volumeDb: -9 })])));
    expect(doc.presets.flatMap((p, i) => (p.settings.volumeDb === -9 ? [i] : []))).toEqual([5, 6, 7, 8, 9]);
    doc.undo();
    expect(doc.presets).toBe(before);
    expect(doc.canUndo).toBe(false);
  });
});

describe("the user's own tunings and labels", () => {
  const memory = (initial: string | null = null): Texts => {
    let text = initial;
    return { get: () => text, set: (_, value) => void (text = value) };
  };
  const sad = [-5, 0, 0, 3, 0, 0];

  it("are kept, found and deleted", () => {
    const texts = memory();
    new SavedTunings(texts).add("Sad", sad);
    const again = new SavedTunings(texts);
    expect(findTuning(again.all, sad)?.name).toBe("Sad");
    again.remove("Sad");
    expect(again.all).toEqual([]);
  });

  it("need a new name", () => {
    const tunings = new SavedTunings(memory());
    tunings.add("Sad", sad);
    for (const name of ["", "sad", "drop d"]) expect(() => tunings.add(name, sad)).toThrow();
    expect(tunings.all.length).toBe(1);
  });

  it("survive damaged texts", () => {
    expect(new SavedTunings(memory("{")).all).toEqual([]);
    expect(new SavedTunings(memory('[null, {"name": "Bad", "semitones": [99]}]')).all).toEqual([]);
    expect(new Labels(memory("[")).of("Spank")).toBe("Spank");
  });

  it("keep one label when another is set", () => {
    const texts = memory();
    new Labels(texts).set("Spank", "My strat");
    new Labels(texts).set("Semi BluesKing", "Blues");
    expect(["Spank", "Semi BluesKing"].map((name) => new Labels(texts).of(name))).toEqual(["My strat", "Blues"]);
    new Labels(texts).set("Spank", "");
    expect(new Labels(texts).of("Spank")).toBe("Spank");
  });

  it("have built-in names that differ", () => {
    expect(new Set(BUILT_IN_TUNINGS.map((t) => t.name)).size).toBe(BUILT_IN_TUNINGS.length);
  });
});

describe("the usual parts", () => {
  it("are known for every pickup but the 89s, and exist", () => {
    expect(PICKUPS.filter((p) => !usualParts(p.name)).map((p) => p.name).sort()).toEqual(["89 Bridge", "89 Neck"]);
    for (const { name } of PICKUPS) {
      for (const [part, value] of Object.entries(usualParts(name) ?? {})) {
        expect(value in PARTS[part as keyof typeof PARTS]).toBe(true);
      }
    }
  });
});
