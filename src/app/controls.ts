/** The small building blocks of the preset form. */
import type { Limits } from "../editor/settings";

export type Children = (Node | string)[];

export function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  properties: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Children
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), properties);
  node.append(...children);
  return node;
}

/** An element around a drawing from guitar-art.ts. */
export function drawing(className: string, svg: string): HTMLElement {
  return make("span", { className, innerHTML: svg });
}

export function button(text: string, onclick: (() => void) | null, className = ""): HTMLButtonElement {
  const id = `action-${text.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`; // lets focus survive a redraw
  return make("button", { type: "button", id, onclick, disabled: onclick === null, className }, text);
}

/** A button that shows whether it is the current choice. */
export function choice(id: string, className: string, chosen: boolean, onclick: () => void, ...children: Children) {
  return make("button", { type: "button", id, className, ariaPressed: String(chosen), onclick }, ...children);
}

export function numberInput(id: string, label: string, value: number, limits: Limits, set: (value: number) => void) {
  const input = make("input", { type: "number", id, ariaLabel: label });
  Object.assign(input, { min: String(limits.min), max: String(limits.max), step: "any", value: String(value) });
  input.addEventListener("change", () => {
    // An emptied or unreadable box goes back to what it was.
    if (Number.isFinite(input.valueAsNumber)) set(input.valueAsNumber);
    else input.value = String(value);
  });
  return input;
}

export function checkbox(id: string, label: string, checked: boolean, set: (checked: boolean) => void) {
  const input = make("input", { type: "checkbox", id, checked, ariaLabel: label });
  input.addEventListener("change", () => set(input.checked));
  return input;
}

export function field(label: string, ...controls: Children): HTMLElement {
  return make("div", { className: "field" }, make("span", {}, label), ...controls);
}

export function table(headings: string[], rows: Children[]): HTMLElement {
  return make(
    "table",
    {},
    make("thead", {}, make("tr", {}, ...headings.map((h) => make("th", { scope: "col" }, h)))),
    make("tbody", {}, ...rows.map((cells) => make("tr", {}, ...cells.map((c) => make("td", {}, c))))),
  );
}

interface SliderOptions {
  id: string;
  label: string;
  value: number;
  limits: Limits;
  /** Show a value, also while it is being dragged. */
  draw(value: number): void;
  /** The value for a drag that began at `start` and is now at `event`. */
  drag(event: PointerEvent, start: PointerEvent): number;
  /** Called once, when the drag ends or a key is pressed. */
  set(value: number): void;
}

/** Makes an element work as a slider for the mouse, touch, keyboard and screen readers. */
function slider(element: HTMLElement, { id, label, value, limits, draw, drag, set }: SliderOptions): void {
  let shown = value;
  const show = (next: number) => {
    const stepped = Number((Math.round(next / limits.step) * limits.step).toFixed(3));
    shown = Math.min(limits.max, Math.max(limits.min, stepped));
    element.ariaValueNow = String(shown);
    draw(shown);
  };
  Object.assign(element, { id, tabIndex: 0, role: "slider", ariaLabel: label });
  Object.assign(element, { ariaValueMin: String(limits.min), ariaValueMax: String(limits.max), ariaValueNow: String(value) });
  draw(value);

  element.addEventListener("pointerdown", (start) => {
    if (start.button !== 0) return;
    element.setPointerCapture(start.pointerId);
    let moved = false;
    const move = (event: PointerEvent) => {
      moved = true;
      show(drag(event, start));
    };
    const end = (event: PointerEvent) => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", end);
      element.removeEventListener("pointercancel", end);
      if (event.type === "pointercancel") show(value);
      else if (!moved) show(drag(event, start));
      if (shown !== value && event.type !== "pointercancel") set(shown);
    };
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", end);
    element.addEventListener("pointercancel", end);
  });
  element.addEventListener("keydown", (event) => {
    const { step, min, max } = limits;
    const steps: Record<string, number> = {
      ArrowUp: value + step, ArrowRight: value + step, ArrowDown: value - step, ArrowLeft: value - step,
      PageUp: value + step * 10, PageDown: value - step * 10, Home: min, End: max,
    };
    const next = steps[event.key];
    if (next === undefined) return;
    event.preventDefault();
    show(next);
    if (shown !== value) set(shown);
  });
}

const DRAG_LENGTH = 180;
const SWEEP = 270;

export interface KnobOptions {
  id: string;
  label: string;
  value: number;
  limits: Limits;
  unit: string;
  set: (value: number) => void;
  /** Above 1 gives more of the turn to the high end, which suits decibels. */
  curve?: number;
  small?: boolean;
}

/** A knob to drag up and down, with a box for typing an exact value. */
export function knob({ id, label, value, limits, unit, set, curve = 1, small = false }: KnobOptions): HTMLElement {
  const toTurn = (v: number) => Math.min(1, Math.max(0, (v - limits.min) / (limits.max - limits.min))) ** curve;
  const fromTurn = (turn: number) => limits.min + Math.min(1, Math.max(0, turn)) ** (1 / curve) * (limits.max - limits.min);
  const dial = make("div", { className: "dial" });
  dial.innerHTML =
    `<svg viewBox="-50 -50 100 100"><path class="track" pathLength="100" d="M-31.1 31.1A44 44 0 1 1 31.1 31.1"/>` +
    `<path class="amount" pathLength="100" d="M-31.1 31.1A44 44 0 1 1 31.1 31.1"/>` +
    `<circle class="cap" r="33"/><path class="pointer" d="M0 -14V-28"/></svg>`;
  const input = numberInput(id, `${label}, ${unit}`, value, limits, set);
  slider(dial, {
    id: `${id}-knob`,
    label: `${label}, ${unit}`,
    value,
    limits,
    draw(v) {
      dial.style.setProperty("--turn", String(toTurn(v)));
      dial.style.setProperty("--angle", `${(toTurn(v) - 0.5) * SWEEP}deg`);
      input.value = String(v);
    },
    drag: (event, start) => fromTurn(toTurn(value) + (start.clientY - event.clientY + event.clientX - start.clientX) / DRAG_LENGTH),
    set,
  });
  return make(
    "div",
    { className: small ? "knob small" : "knob" },
    dial,
    ...(small ? [] : [make("span", { className: "knob-label" }, label)]),
    make("span", { className: "knob-value" }, input, ...(small ? [] : [unit])),
  );
}

/** One string on the neck, with a marker that slides away from standard tuning. */
export function stringLane(string: number, label: string, value: number, limits: Limits, twelve: boolean, set: (value: number) => void) {
  const marker = make("span", { className: "marker" });
  const lane = make("div", { className: twelve ? "lane twelve" : "lane" }, make("span", { className: "string" }), marker);
  lane.style.setProperty("--gauge", `${3.4 - string * 0.4}px`);
  slider(lane, {
    id: `tuning-${string}-lane`,
    label: `${label} tuning, semitones`,
    value,
    limits,
    draw(v) {
      lane.style.setProperty("--at", String((v - limits.min) / (limits.max - limits.min)));
      marker.textContent = v > 0 ? `+${v}` : String(v);
    },
    drag(event) {
      const { left, width } = lane.getBoundingClientRect();
      const inset = 16; // keeps the marker inside at both ends, as in the styles
      return limits.min + ((event.clientX - left - inset) / (width - inset * 2)) * (limits.max - limits.min);
    },
    set,
  });
  return lane;
}
