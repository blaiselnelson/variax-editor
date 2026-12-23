/** The user's own names for bodies and pickups. Kept on this computer, and never part of a file. */
import type { Texts } from "./storage";

export const LABELS_KEY = "variax-editor-labels";
export const LABEL_LENGTH = 40;

export class Labels {
  private readonly texts: Texts;

  constructor(texts: Texts) {
    this.texts = texts;
  }

  private get own(): Record<string, unknown> {
    try {
      return JSON.parse(this.texts.get(LABELS_KEY) ?? "{}") ?? {};
    } catch {
      return {};
    }
  }

  /** What to call a part, by its built-in name. */
  of(name: string): string {
    const { own } = this;
    const label = Object.hasOwn(own, name) ? own[name] : undefined;
    return typeof label === "string" ? label : name;
  }

  /** An empty label brings back the built-in name. */
  set(name: string, label: string): void {
    const { [name]: _old, ...others } = this.own;
    this.texts.set(LABELS_KEY, JSON.stringify(label && label !== name ? { ...others, [name]: label } : others));
  }
}
