/**
 * One preset, laid out like Workbench HD: the guitar with its pickups or
 * strings beside it, a row of bodies below, then the knobs. Rebuilt after every
 * change, so it always shows what is stored.
 */
import { PICKUPS, usualParts } from "../editor/catalog";
import type { EditorDocument } from "../editor/document";
import type { EditablePreset, Part } from "../editor/preset";
import {
  LIMITS, NAME_LENGTH, PARTS, PICKUP_NAMES, STRING_NAMES, TWELVE_STRING, moveTogether,
  type Limits, type PartSetting, type PerString, type PickupSettings, type Settings,
} from "../editor/settings";
import { noteName } from "../protocol/models";
import { button, checkbox, choice, drawing, field, knob, make, numberInput, stringLane, table } from "./controls";
import { bodyThumbnail, guitarSvg, pickupThumbnail } from "./guitar-art";
import { LABEL_LENGTH, type Labels } from "./labels";
import type { Photos } from "./photos";
import { movablePickup } from "./movable-pickup";
import { BUILT_IN_TUNINGS, findTuning, type Tuning } from "./tunings";

/** What is on show. Kept between presets, and not part of the file. */
export interface FormView {
  tab: "pickups" | "strings" | "pots";
  /** Counted from the bridge, as in the file. */
  pickup: number;
  /** Changes go to all five presets of the bank. */
  bankLink: boolean;
  /** Which settings change for all six strings together. */
  linked: readonly StringSetting[];
  /** The names of bodies and pickups can be typed over. */
  labelling: boolean;
}
type StringSetting = "tuning" | "level" | "cents" | "mix";

export interface PresetActions {
  /** Applies a change, to the whole bank when that is linked, or reports why it isn't possible. */
  change(edit: (preset: EditablePreset) => EditablePreset): void;
  /** Names stay separate, also when the bank is linked. */
  rename(name: string): void;
  show(view: Partial<FormView>): void;
  select(index: number): void;
  /** null without the user's Workbench HD file. */
  photos: Photos | null;
  labels: Labels;
  setLabel(name: string, label: string): void;
  /** The user's own. */
  tunings: readonly Tuning[];
  saveTuning(name: string, semitones: readonly number[]): void;
  deleteTuning(name: string): void;
  copy(): void;
  /** null while nothing is copied. */
  paste: (() => void) | null;
  /** null when this preset is unchanged. */
  revert: (() => void) | null;
  /** null unless storing is switched on and possible for this slot. */
  store: (() => void) | null;
}

const UNKNOWN_PART = "Not recognised";
const partLabel = (part: Part | null | undefined, { labels }: PresetActions) => (part ? labels.of(part.name) : UNKNOWN_PART);
/** Pickups as they sit under the strings, neck first. */
const NECK_FIRST = [2, 1, 0];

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
  const strip = bankStrip(doc, index, view, actions);
  if (preset.locked) {
    return [...strip, make("h2", {}, settings.name || "Unnamed preset"), make("p", { className: "bad" }, preset.locked), buttons];
  }

  const name = make("input", { id: "name", ariaLabel: "Name", maxLength: NAME_LENGTH, value: settings.name });
  name.addEventListener("change", () => actions.rename(name.value.trim()));

  return [
    ...strip,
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
          : view.tab === "strings" ? stringPanel(doc, settings, view, actions, change) : potPanel(settings, actions, change)),
      ),
    ),
    ...bodyRow(doc, preset, view, actions),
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

/** The five positions of the pickup switch, in the order of the preset list. */
function bankStrip(doc: EditorDocument, index: number, view: FormView, actions: PresetActions): Node[] {
  const bank = doc.bankOf(index);
  if (bank.length === 1) return [];
  const positions = bank.map((i) => {
    const { pickup } = doc.location(i);
    return choice(`position-${i}`, "position", i === index, () => actions.select(i),
      make("span", { className: "slot" }, String(pickup ?? i + 1)), doc.presets[i]!.settings.name || "Unnamed");
  });
  return [
    make(
      "div",
      { id: "strip", className: view.bankLink ? "strip linked" : "strip", role: "group", ariaLabel: "Pickup switch positions" },
      choice("bank-link", "link", view.bankLink, () => actions.show({ bankLink: !view.bankLink }), "Bank Link"),
      ...positions,
    ),
    ...(view.bankLink
      ? [make("p", { className: "hint" }, "Changes go to all five presets. Names, pasting and undoing a preset's changes stay separate.")]
      : []),
  ];
}

/** Switches a setting between one string and all six. */
function stringLink(setting: StringSetting, label: string, view: FormView, actions: PresetActions): HTMLElement {
  const on = view.linked.includes(setting);
  const link = choice(`link-${setting}`, "link", on, () =>
    actions.show({ linked: on ? view.linked.filter((s) => s !== setting) : [...view.linked, setting] }), "Link");
  link.ariaLabel = `Link ${label} of all strings`;
  return link;
}

/** The values after string `i` is set, moving the others along when they are linked. */
function setString(view: FormView, setting: StringSetting, values: PerString, i: number, value: number, limits: Limits): PerString {
  return view.linked.includes(setting) ? moveTogether(values, i, value, limits, setting === "tuning") : values.with(i, value);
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
  const picture = drawing("picture", guitarSvg(preset.body?.name, pickups, settings.pitchShiftOn, actions.photos));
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
  return make("div", { className: "stage" }, make("h3", { id: "body-name" }, partLabel(preset.body, actions)), picture);
}

/** One body or pickup to choose, or while labelling, to rename. */
function partTile(id: string, part: Part, art: string, chosen: boolean, view: FormView, actions: PresetActions, use: () => void): HTMLElement {
  const picture = drawing("art", art);
  const label = actions.labels.of(part.name);
  const className = part.missing ? "tile missing" : "tile";
  if (!view.labelling) {
    const tile = choice(id, className, chosen, use, picture, label);
    tile.disabled = part.missing === true;
    return tile;
  }
  const input = make("input", { id: `${id}-label`, ariaLabel: `Label for ${part.name}`, placeholder: part.name, maxLength: LABEL_LENGTH, value: label });
  input.addEventListener("change", () => actions.setLabel(part.name, input.value.trim()));
  return make("div", { className }, picture, input);
}

function bodyRow(doc: EditorDocument, preset: EditablePreset, view: FormView, actions: PresetActions): Node[] {
  const row = make(
    "div",
    { id: "bodies", className: "picker bodies", role: "group", ariaLabel: "Bodies" },
    ...doc.bodies.map((part) =>
      partTile(`body-${part.id}`, part, bodyThumbnail(part.name, actions.photos), part.id === preset.body?.id, view, actions, () =>
        actions.change((current) => current.withBody(part))),
    ),
  );
  const labelling = choice("labelling", "link", view.labelling, () => actions.show({ labelling: !view.labelling }), "Edit labels");
  const hint = view.labelling
    ? "Type your own names for bodies and pickups. Empty a box to bring back the built-in name. They are kept on this computer."
    : [...doc.bodies, ...doc.pickups].some((part) => part.missing)
      ? "Greyed-out bodies and pickups aren't in any preset of your guitar. To add them, open a backup from another guitar, or Line 6's firmware file. See How to connect your guitar."
      : "";
  return [row, make("p", { className: "hint" }, labelling, " ", hint)];
}

function pickupPanel(doc: EditorDocument, preset: EditablePreset, view: FormView, actions: PresetActions, change: Change): Node[] {
  const { settings } = preset;
  const selected = view.pickup;
  const cards = NECK_FIRST.map((i) => {
    const label = PICKUP_NAMES[i]!;
    const part = preset.pickups[i];
    const { on } = settings.pickups[i]!;
    return make(
      "div",
      { className: on ? "card" : "card off" },
      choice(`pickup-${i}`, "tile", i === selected, () => actions.show({ pickup: i }),
        make("strong", {}, label), drawing("art", pickupThumbnail(part?.name ?? UNKNOWN_PART, actions.photos)), partLabel(part, actions)),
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
          partTile(`part-${part.id}`, part, pickupThumbnail(part.name, actions.photos), part.id === preset.pickups[selected]?.id, view, actions, () =>
            actions.change((current) => current.withPickup(selected, part))),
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

function potPanel(settings: Settings, { labels }: PresetActions, change: Change): Node[] {
  const menu = (label: string, name: string, part: PartSetting) => {
    const value = settings.parts[part];
    const select = make("select", { id: part, ariaLabel: `${name} ${label.toLowerCase()}` });
    if (!(value in PARTS[part])) select.append(new Option(UNKNOWN_PART, "", true, true));
    PARTS[part].forEach((text, i) => select.append(new Option(text, String(i), false, i === value)));
    select.addEventListener("change", () => change((current) => ({ parts: { ...current.parts, [part]: Number(select.value) } })));
    return make("label", {}, make("span", {}, label), select);
  };
  const defaults = make("select", { id: "usual-parts" }, new Option("Choose a pickup", "", true, true));
  for (const { name } of [...PICKUPS].sort((a, b) => a.name.localeCompare(b.name))) {
    if (usualParts(name)) defaults.append(new Option(labels.of(name), name));
  }
  defaults.addEventListener("change", () => change((current) => ({ parts: { ...current.parts, ...usualParts(defaults.value) } })));
  const control = (name: string, ...menus: Node[]) => make("div", { className: "pot" }, make("h3", {}, `${name} control`), ...menus);
  return [
    make("p", { className: "field" }, make("label", {}, "Use the usual parts for", defaults)),
    control("Volume", menu("Resistance", "Volume", "volumeResistance"), menu("Taper", "Volume", "volumeTaper")),
    control("Tone", menu("Resistance", "Tone", "toneResistance"), menu("Capacitance", "Tone", "toneCapacitance")),
    make("p", { className: "hint" }, "These are the electronic parts of the modelled guitar. They change how its volume and tone knobs sound."),
  ];
}

function stringPanel(doc: EditorDocument, settings: Settings, view: FormView, actions: PresetActions, change: Change): Node[] {
  // Moving a string means wanting to hear it, so that also switches the tuning on.
  const tune = (tuning: (current: readonly number[]) => readonly number[]) =>
    change((current) => ({ tuning: tuning(current.tuning), tuningOn: true }));
  const own = findTuning(actions.tunings, settings.tuning);
  const known = own ?? findTuning(BUILT_IN_TUNINGS, settings.tuning);
  const menu = make("select", { id: "tuning-preset", ariaLabel: "Tuning" });
  if (!known) menu.append(new Option("Custom", "", true, true));
  const options = (tunings: readonly Tuning[]) => tunings.map((t) => new Option(t.name, t.name, false, t === known));
  menu.append(...options(BUILT_IN_TUNINGS));
  if (actions.tunings.length) menu.append(make("optgroup", { label: "Your tunings" }, ...options(actions.tunings)));
  menu.addEventListener("change", () => {
    const chosen = [...BUILT_IN_TUNINGS, ...actions.tunings].find((t) => t.name === menu.value);
    if (chosen) tune(() => chosen.semitones);
  });
  const newName = make("input", { id: "tuning-name", ariaLabel: "Name for this tuning", placeholder: "Name this tuning", maxLength: 30 });
  const save = () => actions.saveTuning(newName.value.trim(), settings.tuning);
  newName.addEventListener("keydown", (event) => {
    if (event.key === "Enter") save();
  });
  const manage = own
    ? [button("Delete tuning", () => actions.deleteTuning(own.name))]
    : known ? [] : [newName, button("Save tuning", save)];

  const rows = STRING_NAMES.map((string, i) => {
    const semitones = settings.tuning[i]!;
    const set = (value: number) => tune((current) => setString(view, "tuning", current, i, value, LIMITS.tuning));
    return [
      make("span", { className: "note", title: `${string} string` }, noteName(i, semitones)),
      stringLane(i, string, semitones, LIMITS.tuning, settings.pitchShiftOn, set),
      numberInput(`tuning-${i}`, `${string} tuning in semitones`, semitones, LIMITS.tuning, set),
      knob({
        id: `level-${i}`, label: `${string} level`, unit: "%", value: settings.stringLevels[i]!, limits: LIMITS.percent, small: true,
        set: (level) => change((current) => ({ stringLevels: setString(view, "level", current.stringLevels, i, level, LIMITS.percent) })),
      }),
    ];
  });
  const heading = (...content: (Node | string)[]) => make("span", { className: "heading" }, ...content);
  return [
    make(
      "div",
      { className: "field" },
      make("label", {}, checkbox("tuning-on", "Use this preset's own tuning", settings.tuningOn, (tuningOn) => change(() => ({ tuningOn }))), "Own tuning"),
      menu,
      ...manage,
    ),
    make(
      "div",
      { className: settings.tuningOn ? "fretboard" : "fretboard unused" },
      heading("Note"), heading("Semitones from standard", stringLink("tuning", "tuning", view, actions)), heading(""),
      heading("Volume, %", stringLink("level", "volume", view, actions)),
      // The low string goes at the bottom, as when looking down at your own guitar.
      ...rows.reverse().flat(),
    ),
    ...pitchShift(doc, settings, view, actions, change),
  ];
}

function pitchShift(doc: EditorDocument, settings: Settings, view: FormView, actions: PresetActions, change: Change): Node[] {
  const rows = STRING_NAMES.map((string, i) => {
    const shift = splitShift(settings.pitchShift[i]!);
    return [
      string,
      checkbox(`octave-${i}`, `${string} octave up`, shift.octave, (octave) =>
        change((current) => {
          const { cents } = splitShift(current.pitchShift[i]!);
          return { pitchShift: current.pitchShift.with(i, joinShift(octave, octave ? Math.min(0, cents) : cents)) };
        }),
      ),
      numberInput(`cents-${i}`, `${string} shift in cents`, shift.cents, LIMITS.shiftCents, (cents) =>
        change((current) => {
          const shifts = current.pitchShift.map(splitShift);
          const all = setString(view, "cents", shifts.map((s) => s.cents), i, cents, LIMITS.shiftCents);
          return {
            pitchShift: all.map((c, string) => {
              const { octave } = shifts[string]!;
              return joinShift(octave, octave && string !== i ? Math.min(0, c) : c); // an octave can't be raised further
            }),
          };
        }),
      ),
      numberInput(`mix-${i}`, `${string} shift mix in percent`, settings.pitchShiftMix[i]!, LIMITS.percent, (mix) =>
        change((current) => ({ pitchShiftMix: setString(view, "mix", current.pitchShiftMix, i, mix, LIMITS.percent) })),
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
    ...(settings.pitchShiftOn ? [table(
          [["String"], ["Octave"], ["Cents", stringLink("cents", "cents", view, actions)], ["Mix, %", stringLink("mix", "mix", view, actions)]],
          rows.reverse(),
        )] : []),
  ];
}
