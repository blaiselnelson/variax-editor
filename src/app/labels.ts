/** The user's own names for bodies and pickups. Kept on this computer, and never part of a file. */
const KEY = "variax-editor-labels";
export const LABEL_LENGTH = 40;

export class Labels {
  private own: Record<string, string> = {};

  constructor() {
    try {
      this.own = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
    } catch {
      // Unreadable, or the browser refuses storage: start with the built-in names.
    }
  }

  /** What to call a part, by its built-in name. */
  of(name: string): string {
    const label = Object.hasOwn(this.own, name) ? this.own[name] : undefined;
    return typeof label === "string" ? label : name;
  }

  /** An empty label brings back the built-in name. */
  set(name: string, label: string): void {
    const { [name]: _old, ...others } = this.own;
    this.own = label && label !== name ? { ...others, [name]: label } : others;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.own));
    } catch {
      throw new Error("This browser doesn't let the page keep labels. They last until you close it.");
    }
  }
}
