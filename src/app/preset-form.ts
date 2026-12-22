/**
 * One preset, laid out like Workbench HD: the guitar with its pickups or
 * strings beside it, a row of bodies below, then the knobs. Rebuilt after every
 * change, so it always shows what is stored.
 */
import type { EditorDocument } from "../editor/document";
import type { EditablePreset } from "../editor/preset";
import {
  LIMITS, NAME_LENGTH, PARTS, PICKUP_NAMES, STRING_NAMES, TWELVE_STRING, sameValues,
  type PartSetting, type PickupSettings, type Settings,
} from "../editor/settings";
import { noteName } from "../protocol/models";
import { button, checkbox, choice, drawing, field, knob, make, numberInput, stringLane, table } from "./controls";
import { bodyThumbnail, guitarSvg, pickupThumbnail } from "./guitar-art";
import { movablePickup } from "./movable-pickup";

/** What is on show. Kept between presets, and not part of the file. */
export interface FormView {
  tab: "pickups" | "strings" | "pots";
  /** Counted from the bridge, as in the file. */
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
/** Pickups as they sit under the strings, neck first. */
const NECK_FIRST = [2, 1, 0];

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
      stage(preset, view, actions, change),
      make(
        "div",
        { className: "bench-panel" },
        make(
          "div",
          { className: "tabs" },
          choice("tab-pickups", "tab", view.tab === "pickups", () => actions.show({ tab: "pickups" }), "Pickups"),
          choice("tab-strings", "tab", view.tab === "strings", () => actions.show({ tab: "strings" }), "Strings"),
          choice("tab-pots", "tab", view.tab === "pots", () => actions.show({ tab: "pots" }), "Pots"),
        ),
        ...(view.tab === "pickups"
          ? pickupPanel(doc, preset, view, actions, change)
          : view.tab === "strings" ? stringPanel(doc, settings, change) : potPanel(settings, change)),
      ),
    ),
    ...bodyRow(doc, preset, actions),
    make(
      "div",
      { className: "knobs" },
      knob({
        id: "volume", label: "Preset volume", unit: "dB", value: settings.volumeDb, limits: LIMITS.volumeDb,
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

function changePickup(change: Change, i: number, changes: Partial<PickupSettings>): void {
  change((current) => ({ pickups: current.pickups.with(i, { ...current.pickups[i]!, ...changes }) }));
}

function stage(preset: EditablePreset, view: FormView, actions: PresetActions, change: Change): HTMLElement {
  const { settings } = preset;
  const pickups = preset.pickups.map((part, i) => ({
    name: part?.name ?? UNKNOWN_PART,
    ...settings.pickups[i]!,
    selected: view.tab === "pickups" && view.pickup === i,
  }));
  const picture = drawing("picture", guitarSvg(preset.body?.name, pickups, settings.pitchShiftOn));
  pickups.forEach((pickup, i) => {
    const spot = picture.querySelector<SVGGElement>(`#spot-${i}`)!;
    const select = () => actions.show({ tab: "pickups", pickup: i });
    movablePickup(spot, pickup, select, (moved) => changePickup(change, i, moved));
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
  const cards = NECK_FIRST.map((i) => {
    const label = PICKUP_NAMES[i]!;
    const partName = preset.pickups[i]?.name ?? UNKNOWN_PART;
    const { on } = settings.pickups[i]!;
    return make(
      "div",
      { className: on ? "card" : "card off" },
      choice(`pickup-${i}`, "tile", i === selected, () => actions.show({ pickup: i }),
        make("strong", {}, label), drawing("art", pickupThumbnail(partName)), partName),
      make("label", {}, checkbox(`pickup-${i}-on`, `${label} pickup on`, on, (next) => changePickup(change, i, { on: next })), "On"),
    );
  });
  const label = PICKUP_NAMES[selected]!;
  const current = settings.pickups[selected]!;
  const pair = settings.pickups.filter((p) => p.on).length === 2;
  return [
    make(
      "div",
      { className: pair ? "field switches" : "field switches unused" },
      partSwitch("Wiring", "wiring", settings, change),
      partSwitch("Polarity", "polarity", settings, change),
      ...(pair ? [] : [make("span", { className: "hint" }, "For two pickups together")]),
    ),
    make("div", { className: "cards" }, ...cards),
    make(
      "div",
      { className: "pickup-detail" },
      make(
        "div",
        { className: "pickup-settings" },
        knob({
          id: "pickup-level", label: `${label} level`, unit: "dB", value: current.levelDb,
          limits: LIMITS.pickupLevelDb, set: (levelDb) => changePickup(change, selected, { levelDb }),
        }),
        make("label", {}, "Position",
          numberInput("pickup-position", `${label} position, inches from the bridge`, current.position, LIMITS.pickupPosition,
            (position) => changePickup(change, selected, { position })), "in"),
        make("label", {}, "Angle",
          numberInput("pickup-angle", `${label} angle in degrees`, current.angle, LIMITS.pickupAngle,
            (angle) => changePickup(change, selected, { angle })), "°"),
      ),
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
    make("p", { className: "hint" }, "On the guitar, drag a pickup to move it, or drag one of its ends to turn it. Position is measured from the bridge."),
  ];
}

function partSwitch(label: string, part: PartSetting, settings: Settings, change: Change): HTMLElement {
  const choices = PARTS[part].map((name, value) =>
    choice(`${part}-${value}`, "segment", settings.parts[part] === value, () =>
      change((current) => ({ parts: { ...current.parts, [part]: value } })), name),
  );
  return make("div", { className: "switch", role: "group", ariaLabel: label }, label, make("span", { className: "segments" }, ...choices));
}

function potPanel(settings: Settings, change: Change): Node[] {
  const menu = (label: string, name: string, part: PartSetting) => {
    const value = settings.parts[part];
    const select = make("select", { id: part, ariaLabel: `${name} ${label.toLowerCase()}` });
    if (!(value in PARTS[part])) select.append(new Option(UNKNOWN_PART, "", true, true));
    PARTS[part].forEach((text, i) => select.append(new Option(text, String(i), false, i === value)));
    select.addEventListener("change", () => change((current) => ({ parts: { ...current.parts, [part]: Number(select.value) } })));
    return make("label", {}, make("span", {}, label), select);
  };
  const control = (name: string, ...menus: Node[]) => make("div", { className: "pot" }, make("h3", {}, `${name} control`), ...menus);
  return [
    control("Volume", menu("Resistance", "Volume", "volumeResistance"), menu("Taper", "Volume", "volumeTaper")),
    control("Tone", menu("Resistance", "Tone", "toneResistance"), menu("Capacitance", "Tone", "toneCapacitance")),
    make("p", { className: "hint" }, "These are the electronic parts of the modelled guitar. They change how its volume and tone knobs sound."),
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
        id: `level-${i}`, label: `${string} level`, unit: "%", value: settings.stringLevels[i]!, limits: LIMITS.percent, small: true,
        set: (level) => change((current) => ({ stringLevels: current.stringLevels.with(i, level) })),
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
      heading("Note"), heading("Semitones from standard"), heading(""), heading("Volume, %"),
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
      "Parallel pitch",
      checkbox("shift-on", "Parallel pitch", settings.pitchShiftOn, (pitchShiftOn) =>
        // The guitar keeps leftovers here while the shift is off, so start from a known sound.
        change(() => (pitchShiftOn && doc.backup ? { pitchShiftOn, ...TWELVE_STRING } : { pitchShiftOn })),
      ),
      button("Set up a 12-string", () => change(() => ({ pitchShiftOn: true, ...TWELVE_STRING }))),
    ),
    ...(settings.pitchShiftOn ? [table(["String", "Octave", "Cents", "Mix, %"], rows.reverse())] : []),
  ];
}
