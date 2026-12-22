/**
 * One preset, laid out like Workbench HD: the guitar with its pickups or
 * strings beside it, a row of bodies below, then the knobs. Rebuilt after every
 * change, so it always shows what is stored.
 */
import type { EditorDocument } from "../editor/document";
import type { EditablePreset } from "../editor/preset";
import { LIMITS, NAME_LENGTH, STRING_NAMES, TWELVE_STRING, sameValues, type Settings } from "../editor/settings";
import { noteName } from "../protocol/models";
import { button, checkbox, choice, drawing, field, knob, make, numberInput, stringLane, table } from "./controls";
import { PICKUP_SPOTS, bodyThumbnail, guitarSvg, pickupThumbnail } from "./guitar-art";

/** What is on show. Kept between presets, and not part of the file. */
export interface FormView {
  tab: "pickups" | "strings";
  pickup: number;
}

export interface PresetActions {
  /** Applies a change and redraws, or reports why it isn't possible. */
  change(edit: (preset: EditablePreset) => EditablePreset): void;
  show(view: Partial<FormView>): void;
  copy(): void;
  /** null while nothing is copied. */
  paste: (() => void) | null;
  /** null when this preset is unchanged. */
  revert: (() => void) | null;
  /** null unless storing is switched on and possible for this slot. */
  store: (() => void) | null;
}

const UNKNOWN_PART = "Not recognised";
const DECIBEL_CURVE = 2;

const TUNINGS: readonly [name: string, semitones: readonly number[]][] = [
  ["Standard", [0, 0, 0, 0, 0, 0]],
  ["Drop D", [-2, 0, 0, 0, 0, 0]],
  ["Half step down", [-1, -1, -1, -1, -1, -1]],
  ["Whole step down", [-2, -2, -2, -2, -2, -2]],
  ["Drop C", [-4, -2, -2, -2, -2, -2]],
  ["Baritone", [-5, -5, -5, -5, -5, -5]],
  ["DADGAD", [-2, 0, 0, 0, -2, -2]],
  ["Open D", [-2, 0, 0, -1, -2, -2]],
  ["Open E", [0, 2, 2, 1, 0, 0]],
  ["Open G", [-2, -2, 0, 0, 0, -2]],
  ["Open A", [0, 0, 2, 2, 2, 0]],
];

/** Pitch shift as Workbench HD shows it: an octave or not, then cents around that. */
function splitShift(semitones: number): { octave: boolean; cents: number } {
  const octave = semitones >= 11;
  return { octave, cents: Math.round((semitones - (octave ? 12 : 0)) * 100) };
}
function joinShift(octave: boolean, cents: number): number {
  return Math.round((octave ? 12 : 0) * 100 + cents) / 100;
}

export function presetForm(doc: EditorDocument, index: number, view: FormView, actions: PresetActions): Node[] {
  const preset = doc.presets[index]!;
  const { settings } = preset;
  // Work from the latest settings: the form can be one change behind while it waits to redraw.
  const change = (edit: (current: Settings) => Partial<Settings>) =>
    actions.change((current) => current.withSettings({ ...current.settings, ...edit(current.settings) }));
  const update = (changes: Partial<Settings>) => change(() => changes);

  const buttons = make(
    "div",
    { className: "actions" },
    button("Copy", preset.locked ? null : actions.copy),
    button("Paste", actions.paste),
    button("Undo all changes to this preset", actions.revert),
  );
  if (actions.store) buttons.append(button("Store on guitar (untested)", actions.store, "danger"));
  if (preset.locked) {
    return [make("h2", {}, settings.name || "Unnamed preset"), make("p", { className: "bad" }, preset.locked), buttons];
  }

  const name = make("input", { id: "name", ariaLabel: "Name", maxLength: NAME_LENGTH, value: settings.name });
  name.addEventListener("change", () => update({ name: name.value.trim() }));

  return [
    make("div", { className: "preset-bar" }, name, buttons),
    make(
      "div",
      { className: "bench" },
      stage(preset, view, actions),
      make(
        "div",
        { className: "bench-panel" },
        make(
          "div",
          { className: "tabs" },
          choice("tab-pickups", "tab", view.tab === "pickups", () => actions.show({ tab: "pickups" }), "Pickups"),
          choice("tab-strings", "tab", view.tab === "strings", () => actions.show({ tab: "strings" }), "Strings"),
        ),
        ...(view.tab === "pickups" ? pickupPanel(doc, preset, view, actions, change) : stringPanel(doc, settings, change)),
      ),
    ),
    ...bodyRow(doc, preset, actions),
    make(
      "div",
      { className: "knobs" },
      knob({
        id: "volume", label: "Volume", unit: "dB", value: settings.volumeDb, limits: LIMITS.volumeDb, curve: DECIBEL_CURVE,
        set: (volumeDb) => update({ volumeDb }),
      }),
      make(
        "div",
        { className: settings.tone === null ? "tone unused" : "tone" },
        ...(settings.tone === null
          ? [make("p", { className: "hint" }, "Tone follows the knob on the guitar.")]
          : [knob({ id: "tone", label: "Tone", unit: "%", value: settings.tone, limits: LIMITS.percent, set: (tone) => update({ tone }) })]),
        make("label", {}, checkbox("tone-saved", "Save tone with preset", settings.tone !== null, (on) => update({ tone: on ? 100 : null })), "Save tone with preset"),
      ),
      knob({
        id: "blend", label: "Magnetic pickup blend", unit: "%", value: settings.magneticBlend, limits: LIMITS.percent,
        set: (magneticBlend) => update({ magneticBlend }),
      }),
    ),
  ];
}

type Change = (edit: (current: Settings) => Partial<Settings>) => void;

function stage(preset: EditablePreset, view: FormView, actions: PresetActions): HTMLElement {
  const { settings } = preset;
  const pickups = preset.pickups.map((part, i) => ({
    name: part?.name ?? UNKNOWN_PART,
    on: settings.pickups[i]!.on,
    selected: view.tab === "pickups" && view.pickup === i,
  }));
  const picture = drawing("picture", guitarSvg(preset.body?.name, pickups, settings.pitchShiftOn));
  PICKUP_SPOTS.forEach((_, i) => {
    const spot = picture.querySelector<SVGGElement>(`#spot-${i}`)!;
    const select = () => actions.show({ tab: "pickups", pickup: i });
    spot.addEventListener("click", select);
    spot.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      select();
    });
  });
  return make("div", { className: "stage" }, make("h3", { id: "body-name" }, preset.body?.name ?? UNKNOWN_PART), picture);
}

function bodyRow(doc: EditorDocument, preset: EditablePreset, actions: PresetActions): Node[] {
  const row = make(
    "div",
    { id: "bodies", className: "picker bodies", role: "group", ariaLabel: "Bodies" },
    ...doc.bodies.map((part) =>
      choice(`body-${part.id}`, "tile", part.id === preset.body?.id, () => actions.change((current) => current.withBody(part)),
        drawing("art", bodyThumbnail(part.name)), part.name),
    ),
  );
  if (!doc.backup || doc.library) return [row];
  const hint = "These are the bodies and pickups used in this backup. For all of them, use Open a file to open WB2Base.ast from your own copy of Workbench HD.";
  return [row, make("p", { className: "hint" }, hint)];
}

function pickupPanel(doc: EditorDocument, preset: EditablePreset, view: FormView, actions: PresetActions, change: Change): Node[] {
  const { settings } = preset;
  const selected = view.pickup;
  const set = (i: number, changes: { on?: boolean; levelDb?: number }) =>
    change((current) => ({ pickups: current.pickups.with(i, { ...current.pickups[i]!, ...changes }) }));

  const cards = PICKUP_SPOTS.map(({ label }, i) => {
    const partName = preset.pickups[i]?.name ?? UNKNOWN_PART;
    const { on } = settings.pickups[i]!;
    return make(
      "div",
      { className: on ? "card" : "card off" },
      choice(`pickup-${i}`, "tile", i === selected, () => actions.show({ pickup: i }),
        make("strong", {}, label), drawing("art", pickupThumbnail(partName)), partName),
      make("label", {}, checkbox(`pickup-${i}-on`, `${label} pickup on`, on, (next) => set(i, { on: next })), "On"),
    );
  });
  const { label } = PICKUP_SPOTS[selected]!;
  return [
    make("div", { className: "cards" }, ...cards),
    make(
      "div",
      { className: "pickup-detail" },
      knob({
        id: "pickup-level", label: `${label} level`, unit: "dB", value: settings.pickups[selected]!.levelDb,
        limits: LIMITS.pickupLevelDb, curve: DECIBEL_CURVE, set: (levelDb) => set(selected, { levelDb }),
      }),
      make(
        "div",
        { id: "pickup-parts", className: "picker parts", role: "group", ariaLabel: `${label} pickup model` },
        ...doc.pickups.map((part) =>
          choice(`part-${part.id}`, "tile", part.id === preset.pickups[selected]?.id,
            () => actions.change((current) => current.withPickup(selected, part)),
            drawing("art", pickupThumbnail(part.name)), part.name),
        ),
      ),
    ),
    make("p", { className: "hint" }, "Pickups are drawn in their usual places. Each preset's own pickup position and angle are kept, but can't be shown or edited yet."),
  ];
}

function stringPanel(doc: EditorDocument, settings: Settings, change: Change): Node[] {
  // Moving a string means wanting to hear it, so that also switches the tuning on.
  const tune = (tuning: (current: readonly number[]) => readonly number[]) =>
    change((current) => ({ tuning: tuning(current.tuning), tuningOn: true }));
  const known = TUNINGS.find(([, semitones]) => sameValues(semitones, settings.tuning))?.[0];
  const menu = make("select", { id: "tuning-preset", ariaLabel: "Tuning" });
  if (!known) menu.append(new Option("Custom", "", true, true));
  for (const [name] of TUNINGS) menu.append(new Option(name, name, false, name === known));
  menu.addEventListener("change", () => {
    const chosen = TUNINGS.find(([name]) => name === menu.value);
    if (chosen) tune(() => chosen[1]);
  });

  const rows = STRING_NAMES.map((string, i) => {
    const semitones = settings.tuning[i]!;
    const set = (value: number) => tune((current) => current.with(i, value));
    return [
      make("span", { className: "note", title: `${string} string` }, noteName(i, semitones)),
      stringLane(i, string, semitones, LIMITS.tuning, settings.pitchShiftOn, set),
      numberInput(`tuning-${i}`, `${string} tuning in semitones`, semitones, LIMITS.tuning, set),
      knob({
        id: `level-${i}`, label: `${string} level`, unit: "dB", value: settings.stringLevelsDb[i]!, limits: LIMITS.stringLevelDb,
        curve: DECIBEL_CURVE, small: true,
        set: (level) => change((current) => ({ stringLevelsDb: current.stringLevelsDb.with(i, level) })),
      }),
    ];
  });
  const heading = (text: string) => make("span", { className: "heading" }, text);
  return [
    make(
      "div",
      { className: "field" },
      make("label", {}, checkbox("tuning-on", "Use this preset's own tuning", settings.tuningOn, (tuningOn) => change(() => ({ tuningOn }))), "Own tuning"),
      menu,
    ),
    make(
      "div",
      { className: settings.tuningOn ? "fretboard" : "fretboard unused" },
      heading("Note"), heading("Semitones from standard"), heading(""), heading("Level, dB"),
      // The low string goes at the bottom, as when looking down at your own guitar.
      ...rows.reverse().flat(),
    ),
    ...pitchShift(doc, settings, change),
  ];
}

function pitchShift(doc: EditorDocument, settings: Settings, change: Change): Node[] {
  const setShift = (string: number, edit: (shift: { octave: boolean; cents: number }) => { octave: boolean; cents: number }) =>
    change((current) => {
      const { octave, cents } = edit(splitShift(current.pitchShift[string]!));
      return { pitchShift: current.pitchShift.with(string, joinShift(octave, cents)) };
    });
  const rows = STRING_NAMES.map((string, i) => {
    const shift = splitShift(settings.pitchShift[i]!);
    return [
      string,
      checkbox(`octave-${i}`, `${string} octave up`, shift.octave, (octave) =>
        setShift(i, ({ cents }) => ({ octave, cents: octave ? Math.min(0, cents) : cents })),
      ),
      numberInput(`cents-${i}`, `${string} shift in cents`, shift.cents, LIMITS.shiftCents, (cents) =>
        setShift(i, ({ octave }) => ({ octave, cents })),
      ),
      numberInput(`mix-${i}`, `${string} shift mix in percent`, settings.pitchShiftMix[i]!, LIMITS.percent, (mix) =>
        change((current) => ({ pitchShiftMix: current.pitchShiftMix.with(i, mix) })),
      ),
    ];
  });
  return [
    field(
      "Pitch shift",
      checkbox("shift-on", "Pitch shift", settings.pitchShiftOn, (pitchShiftOn) =>
        // The guitar keeps leftovers here while the shift is off, so start from a known sound.
        change(() => (pitchShiftOn && doc.backup ? { pitchShiftOn, ...TWELVE_STRING } : { pitchShiftOn })),
      ),
      button("Set up a 12-string", () => change(() => ({ pitchShiftOn: true, ...TWELVE_STRING }))),
    ),
    ...(settings.pitchShiftOn ? [table(["String", "Octave", "Cents", "Mix, %"], rows.reverse())] : []),
  ];
}
