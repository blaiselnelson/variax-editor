/** The open file: its preset list, and the form for the selected one. */
import type { EditorDocument } from "../editor/document";
import { mergeSounds, type Sounds } from "../editor/sound-library";
import type { EditablePreset } from "../editor/preset";
import { ART_DEFINITIONS } from "./guitar-art";
import { Labels } from "./labels";
import { releasePhotos, type Photos } from "./photos";
import { presetForm, type FormView } from "./preset-form";
import type { Texts } from "./storage";
import { SavedTunings } from "./tunings";

export interface EditorHooks {
  report(error: unknown): void;
  /** Called after every successful change, to clear old messages. */
  changed(): void;
  /** How to store a slot on the connected guitar, or null when that isn't available. */
  storeAction(doc: EditorDocument, index: number): (() => void) | null;
}

function byId<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

/** Scrolls only the picker, unlike scrollIntoView, which can move the page. */
function revealChoice(picker: HTMLElement): void {
  const chosen = picker.querySelector<HTMLElement>("[aria-pressed=true]");
  if (!chosen) return;
  const [outer, inner] = [picker.getBoundingClientRect(), chosen.getBoundingClientRect()];
  picker.scrollLeft += inner.left - outer.left - (outer.width - inner.width) / 2;
  picker.scrollTop += inner.top - outer.top - (outer.height - inner.height) / 2;
}

export class EditorView {
  private doc: EditorDocument | null = null;
  private selected = 0;
  private view: FormView = { tab: "pickups", pickup: 2, bankLink: false, linked: [], labelling: false };
  private readonly labels: Labels;
  private readonly tunings: SavedTunings;
  /** Which choices the pickers were last scrolled to. */
  private scrolledTo = "";
  private copied: { preset: EditablePreset; from: EditorDocument } | null = null;
  private library: Sounds | null = null;
  private photos: Photos | null = null;
  private readonly hooks: EditorHooks;
  private pointerDown = false;
  private renderWaiting = false;

  constructor(hooks: EditorHooks, texts: Texts) {
    this.hooks = hooks;
    this.labels = new Labels(texts);
    this.tunings = new SavedTunings(texts);
    document.body.insertAdjacentHTML("afterbegin", ART_DEFINITIONS);
    addEventListener("pointerdown", () => (this.pointerDown = true), true);
    for (const type of ["pointerup", "pointercancel"]) {
      addEventListener(type, () => {
        this.pointerDown = false;
        if (this.renderWaiting) setTimeout(() => this.render());
      });
    }
    byId("undo").addEventListener("click", () => this.step((doc) => doc.undo()));
    byId("redo").addEventListener("click", () => this.step((doc) => doc.redo()));
  }

  get document(): EditorDocument | null {
    return this.doc;
  }

  open(doc: EditorDocument): void {
    this.doc = doc;
    this.selected = 0;
    this.view = { ...this.view, bankLink: false };
    this.scrolledTo = "";
    doc.library = this.library;
    this.render();
  }

  /** Makes more bodies and pickups available, also in files opened later. Returns all of them. */
  addSounds(sounds: Sounds): Sounds {
    this.library = mergeSounds(this.library, sounds);
    if (this.doc) this.doc.library = this.library;
    this.render();
    return this.library;
  }

  /** Shows the user's Workbench HD pictures instead of drawings. */
  showPhotos(photos: Photos): void {
    const old = this.photos;
    this.photos = photos;
    this.render();
    if (old) releasePhotos(old);
  }

  render(): void {
    this.renderWaiting = false;
    const { doc } = this;
    byId("editor").hidden = doc === null;
    if (!doc) return;
    byId("document-title").textContent = doc.unsaved ? `${doc.title} (unsaved changes)` : doc.title;
    byId<HTMLButtonElement>("undo").disabled = !doc.canUndo;
    byId<HTMLButtonElement>("redo").disabled = !doc.canRedo;
    this.renderList(doc);
    this.renderPreset(doc);
  }

  private step(change: (doc: EditorDocument) => void): void {
    if (!this.doc) return;
    try {
      change(this.doc);
      this.hooks.changed();
    } catch (error) {
      this.hooks.report(error);
    }
    this.renderSoon();
  }

  /**
   * A field reports its change while the user is already clicking or tabbing to
   * the next control. Redrawing at once would remove that control from under them.
   */
  private renderSoon(): void {
    if (this.renderWaiting) return;
    this.renderWaiting = true;
    if (!this.pointerDown) setTimeout(() => this.render());
  }

  private select(index: number): void {
    // Bank Link must not carry over to a bank it wasn't switched on for.
    if (!this.doc?.bankOf(this.selected).includes(index)) this.view = { ...this.view, bankLink: false };
    this.selected = index;
    this.render();
  }

  private renderList(doc: EditorDocument): void {
    const list = byId("preset-list");
    const { scrollTop } = list;
    let lastBank = "";
    list.replaceChildren(
      ...doc.presets.flatMap((preset, index) => {
        const { bank, pickup } = doc.location(index);
        const item = document.createElement("button");
        item.type = "button";
        item.id = `preset-${index}`;
        item.setAttribute("aria-current", String(index === this.selected));
        const span = (className: string, text: string) =>
          Object.assign(document.createElement("span"), { className, textContent: text });
        const slot = span("slot", String(pickup ?? index + 1));
        if (pickup !== null) slot.title = `Pickup position ${pickup}`;
        const mark = preset.locked ? "Damaged" : doc.isEdited(index) ? "Edited" : "";
        item.append(slot, span("", preset.settings.name || "Unnamed"), span("mark", mark));
        item.addEventListener("click", () => {
          this.select(index);
          byId(`preset-${index}`).focus();
        });
        if (bank === lastBank) return [item];
        lastBank = bank;
        return [Object.assign(document.createElement("h3"), { textContent: bank }), item];
      }),
    );
    list.scrollTop = scrollTop;
  }

  private renderPreset(doc: EditorDocument): void {
    const index = this.selected;
    const panel = byId("preset");
    const focused = panel.contains(document.activeElement) ? document.activeElement?.id : "";
    const { copied, view } = this;
    const scrolled = [...panel.querySelectorAll<HTMLElement>(".picker")].map((p) => ({ id: p.id, top: p.scrollTop, left: p.scrollLeft }));
    panel.replaceChildren(
      ...presetForm(doc, index, view, {
        change: (edit) =>
          this.step(() => {
            const targets = this.view.bankLink ? doc.bankOf(index).filter((i) => !doc.presets[i]!.locked) : [index];
            doc.replaceAll(new Map(targets.map((i) => [i, edit(doc.presets[i]!)])));
          }),
        rename: (name) =>
          this.step(() => {
            const preset = doc.presets[index]!;
            doc.replace(index, preset.withSettings({ ...preset.settings, name }));
          }),
        select: (other) => this.select(other),
        photos: this.photos,
        labels: this.labels,
        setLabel: (name, label) => this.step(() => this.labels.set(name, label)),
        tunings: this.tunings.all,
        saveTuning: (name, semitones) => this.step(() => this.tunings.add(name, semitones)),
        deleteTuning: (name) => this.step(() => this.tunings.remove(name)),
        show: (changes) => {
          this.view = { ...view, ...changes };
          this.render();
        },
        copy: () => {
          this.copied = { preset: doc.presets[index]!, from: doc };
          this.render();
        },
        paste: copied && (() => this.step(() => doc.replace(index, doc.adopt(copied.preset, copied.from)))),
        revert: doc.isEdited(index) ? () => this.step(() => doc.revert(index)) : null,
        store: this.hooks.storeAction(doc, index),
      }),
    );
    // Stay where the user scrolled to, but bring the choices of another preset or pickup into view.
    for (const { id, top, left } of scrolled) document.getElementById(id)?.scrollTo({ top, left, behavior: "instant" });
    const showing = `${index} ${view.tab} ${view.pickup}`;
    if (showing !== this.scrolledTo) {
      this.scrolledTo = showing;
      for (const picker of panel.querySelectorAll<HTMLElement>(".picker")) revealChoice(picker);
    }
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
  }
}
