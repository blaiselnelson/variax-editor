/** The open file: its preset list, and the form for the selected one. */
import type { EditorDocument } from "../editor/document";
import type { SoundLibrary } from "../editor/sound-library";
import type { EditablePreset } from "../editor/preset";
import { presetForm } from "./preset-form";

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

export class EditorView {
  private doc: EditorDocument | null = null;
  private selected = 0;
  private copied: { preset: EditablePreset; from: EditorDocument } | null = null;
  private library: SoundLibrary | null = null;
  private readonly hooks: EditorHooks;
  private pointerDown = false;
  private renderWaiting = false;

  constructor(hooks: EditorHooks) {
    this.hooks = hooks;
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
    doc.library = this.library;
    this.render();
  }

  useLibrary(library: SoundLibrary): void {
    this.library = library;
    if (this.doc) this.doc.library = library;
    this.render();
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
          this.selected = index;
          this.render();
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
    const { copied } = this;
    panel.replaceChildren(
      ...presetForm(doc, index, {
        change: (edit) => this.step(() => doc.replace(index, edit(doc.presets[index]!))),
        copy: () => {
          this.copied = { preset: doc.presets[index]!, from: doc };
          this.render();
        },
        paste: copied && (() => this.step(() => doc.replace(index, doc.adopt(copied.preset, copied.from)))),
        revert: doc.isEdited(index) ? () => this.step(() => doc.revert(index)) : null,
        store: this.hooks.storeAction(doc, index),
      }),
    );
    if (focused) document.getElementById(focused)?.focus();
  }
}
