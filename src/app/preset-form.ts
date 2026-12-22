/** The form for one preset. Rebuilt after every change, so it always shows what is stored. */
import type { EditorDocument } from "../editor/document";
import type { EditablePreset, Part } from "../editor/preset";
import { LIMITS, NAME_LENGTH, STRING_NAMES, TWELVE_STRING, type Limits, type Settings } from "../editor/settings";
import { formatTuning } from "../protocol/models";

export interface PresetActions {
  /** Applies a change and redraws, or reports why it isn't possible. */
  change(edit: (preset: EditablePreset) => EditablePreset): void;
  copy(): void;
  /** null while nothing is copied. */
  paste: (() => void) | null;
  /** null when this preset is unchanged. */
  revert: (() => void) | null;
  /** null unless storing is switched on and possible for this slot. */
  store: (() => void) | null;
}

type Children = (Node | string)[];

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Children
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

function button(text: string, onclick: (() => void) | null, className = ""): HTMLButtonElement {
  const id = `action-${text.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`; // lets focus survive a redraw
  return make("button", { type: "button", id, onclick, disabled: onclick === null, className }, text);
}

function numberInput(id: string, label: string, value: number, limits: Limits, set: (value: number) => void) {
  const input = make("input", { type: "number", id, ariaLabel: label });
  Object.assign(input, { min: String(limits.min), max: String(limits.max), step: "any", value: String(value) });
  input.addEventListener("change", () => {
    // An emptied or unreadable box goes back to what it was.
    if (Number.isFinite(input.valueAsNumber)) set(input.valueAsNumber);
    else input.value = String(value);
  });
  return input;
}

function checkbox(id: string, label: string, checked: boolean, set: (checked: boolean) => void) {
  const input = make("input", { type: "checkbox", id, checked, ariaLabel: label });
  input.addEventListener("change", () => set(input.checked));
  return input;
}

function partSelect(id: string, label: string, current: Part | null, parts: Part[], set: (part: Part) => void) {
  const select = make("select", { id, ariaLabel: label });
  if (!current) select.append(new Option("Not recognised", "", true, true));
  for (const part of parts) select.append(new Option(part.name, String(part.id), false, part.id === current?.id));
  select.addEventListener("change", () => {
    const part = parts.find((p) => String(p.id) === select.value);
    if (part) set(part);
  });
  return select;
}

function field(label: string, ...controls: Children): HTMLElement {
  return make("div", { className: "field" }, make("span", {}, label), ...controls);
}

function table(headings: string[], rows: Children[]): HTMLElement {
  return make(
    "table",
    {},
    make("thead", {}, make("tr", {}, ...headings.map((h) => make("th", { scope: "col" }, h)))),
    make("tbody", {}, ...rows.map((cells) => make("tr", {}, ...cells.map((c) => make("td", {}, c))))),
  );
}

/** Pitch shift as Workbench HD shows it: an octave or not, then cents around that. */
function splitShift(semitones: number): { octave: boolean; cents: number } {
  const octave = semitones >= 11;
  return { octave, cents: Math.round((semitones - (octave ? 12 : 0)) * 100) };
}
function joinShift(octave: boolean, cents: number): number {
  return Math.round((octave ? 12 : 0) * 100 + cents) / 100;
}

export function presetForm(doc: EditorDocument, index: number, actions: PresetActions): Node[] {
  const preset = doc.presets[index]!;
  const { settings } = preset;
  // Work from the latest settings: the form can be one change behind while it waits to redraw.
  const change = (edit: (current: Settings) => Partial<Settings>) =>
    actions.change((current) => current.withSettings({ ...current.settings, ...edit(current.settings) }));
  const update = (changes: Partial<Settings>) => change(() => changes);
  type StringKey = "stringLevelsDb" | "tuning" | "pitchShift" | "pitchShiftMix";
  const setString = (key: StringKey, string: number, value: number) =>
    change((current) => ({ [key]: current[key].with(string, value) }));
  const setShift = (string: number, edit: (shift: { octave: boolean; cents: number }) => { octave: boolean; cents: number }) =>
    change((current) => {
      const { octave, cents } = edit(splitShift(current.pitchShift[string]!));
      return { pitchShift: current.pitchShift.with(string, joinShift(octave, cents)) };
    });

  const heading = make("h2", {}, settings.name || "Unnamed preset");
  const buttons = make(
    "div",
    { className: "actions" },
    button("Copy", preset.locked ? null : actions.copy),
    button("Paste", actions.paste),
    button("Undo all changes to this preset", actions.revert),
  );
  if (actions.store) buttons.append(button("Store on guitar (untested)", actions.store, "danger"));
  if (preset.locked) return [heading, make("p", { className: "bad" }, preset.locked), buttons];

  const name = make("input", { id: "name", ariaLabel: "Name", maxLength: NAME_LENGTH, value: settings.name });
  name.addEventListener("change", () => update({ name: name.value.trim() }));

  const pickups = preset.pickups.map((pickup, i) => {
    const label = `Pickup ${i + 1}`;
    const set = (changes: { on?: boolean; levelDb?: number }) =>
      change((current) => ({ pickups: current.pickups.with(i, { ...current.pickups[i]!, ...changes }) }));
    return [
      String(i + 1),
      checkbox(`pickup-${i}-on`, `${label} on`, settings.pickups[i]!.on, (on) => set({ on })),
      partSelect(`pickup-${i}`, `${label} model`, pickup, doc.pickups, (part) =>
        actions.change((current) => current.withPickup(i, part)),
      ),
      numberInput(`pickup-${i}-level`, `${label} level in dB`, settings.pickups[i]!.levelDb, LIMITS.pickupLevelDb, (levelDb) =>
        set({ levelDb }),
      ),
    ];
  });

  const strings = STRING_NAMES.map((string, i) => {
    const shift = splitShift(settings.pitchShift[i]!);
    return [
      string,
      numberInput(`level-${i}`, `${string} level in dB`, settings.stringLevelsDb[i]!, LIMITS.stringLevelDb, (v) =>
        setString("stringLevelsDb", i, v),
      ),
      numberInput(`tuning-${i}`, `${string} tuning in semitones`, settings.tuning[i]!, LIMITS.tuning, (v) =>
        setString("tuning", i, v),
      ),
      checkbox(`octave-${i}`, `${string} octave up`, shift.octave, (octave) =>
        setShift(i, ({ cents }) => ({ octave, cents: octave ? Math.min(0, cents) : cents })),
      ),
      numberInput(`cents-${i}`, `${string} shift in cents`, shift.cents, LIMITS.shiftCents, (cents) =>
        setShift(i, ({ octave }) => ({ octave, cents })),
      ),
      numberInput(`mix-${i}`, `${string} shift mix in percent`, settings.pitchShiftMix[i]!, LIMITS.percent, (v) =>
        setString("pitchShiftMix", i, v),
      ),
    ];
  });

  return [
    heading,
    buttons,
    field("Name", name),
    field(
      "Body",
      partSelect("body", "Body", preset.body, doc.bodies, (part) => actions.change((current) => current.withBody(part))),
    ),
    ...(doc.backup && !doc.library
      ? [
          make(
            "p",
            { className: "hint" },
            "You can choose the bodies and pickups used in this backup. For all of them, use Open a file to open WB2Base.ast from your own copy of Workbench HD.",
          ),
        ]
      : []),
    field("Volume, dB", numberInput("volume", "Volume in dB", settings.volumeDb, LIMITS.volumeDb, (volumeDb) => update({ volumeDb }))),
    field(
      "Saved tone",
      checkbox("tone-saved", "Save a tone setting", settings.tone !== null, (on) => update({ tone: on ? 100 : null })),
      ...(settings.tone === null
        ? ["Uses the guitar's tone knob"]
        : [numberInput("tone", "Tone in percent", settings.tone, LIMITS.percent, (tone) => update({ tone })), "%"]),
    ),
    field(
      "Magnetic pickup blend",
      numberInput("blend", "Magnetic pickup blend in percent", settings.magneticBlend, LIMITS.percent, (magneticBlend) =>
        update({ magneticBlend }),
      ),
      "%",
    ),

    make("h3", {}, "Pickups"),
    table(["", "On", "Model", "Level, dB"], pickups),

    make("h3", {}, "Strings"),
    field(
      "Own tuning",
      checkbox("tuning-on", "Use this preset's own tuning", settings.tuningOn, (tuningOn) => update({ tuningOn })),
      settings.tuningOn ? formatTuning([...settings.tuning]) : "Off",
    ),
    field(
      "Pitch shift",
      checkbox("shift-on", "Pitch shift", settings.pitchShiftOn, (pitchShiftOn) =>
        // The guitar keeps leftovers here while the shift is off, so start from a known sound.
        update(pitchShiftOn && doc.backup ? { pitchShiftOn, ...TWELVE_STRING } : { pitchShiftOn }),
      ),
      settings.pitchShiftOn ? "On" : "Off",
      button("Set up a 12-string", () => update({ pitchShiftOn: true, ...TWELVE_STRING })),
    ),
    table(["String", "Level, dB", "Tuning, semitones", "Octave", "Cents", "Shift mix, %"], strings),
  ];
}
