/** Moving and turning a pickup on the drawing of the guitar. */
import { LIMITS, clamp, round, type Limits } from "../editor/settings";
import { UNITS_PER_INCH, pickupTransform } from "./guitar-art";

export interface Placement {
  position: number;
  angle: number;
}

/** How far the pointer may wander during a click, in units of the drawing. */
const CLICK_DISTANCE = 2;

/** `select` is called for every press, and `place` once when a drag ends somewhere new. */
export function movablePickup(
  spot: SVGGElement,
  start: Placement,
  select: () => void,
  place: (moved: Partial<Placement>) => void,
): void {
  spot.addEventListener("click", select); // also how screen readers press it
  spot.addEventListener("pointerdown", (down) => {
    if (down.button !== 0) return;
    const drawing = spot.ownerSVGElement!;
    const toDrawing = drawing.getScreenCTM()!.inverse();
    const at = (event: PointerEvent) => new DOMPoint(event.clientX, event.clientY).matrixTransform(toDrawing);
    const turning = (down.target as Element).classList.contains("turn");
    const from = at(down);
    const center = spot.transform.baseVal.getItem(0).matrix;
    const direction = (point: DOMPoint) => (Math.atan2(point.y - center.f, point.x - center.e) * 180) / Math.PI;
    const within = (value: number, limits: Limits) => round(clamp(value, limits), limits.step);
    let moved: Partial<Placement> = {};

    const move = (event: PointerEvent) => {
      const point = at(event);
      if (Math.hypot(point.x - from.x, point.y - from.y) < CLICK_DISTANCE && moved.position === undefined && moved.angle === undefined) return;
      if (turning) {
        const turn = ((direction(point) - direction(from) + 540) % 360) - 180; // the short way round
        moved = { angle: within(clamp(start.angle, LIMITS.pickupAngle) + turn, LIMITS.pickupAngle) };
      } else {
        moved = { position: within(clamp(start.position, LIMITS.pickupPosition) + (from.y - point.y) / UNITS_PER_INCH, LIMITS.pickupPosition) };
      }
      const { position, angle } = { ...start, ...moved };
      spot.setAttribute("transform", pickupTransform(position, angle));
    };
    const end = (event: PointerEvent) => {
      spot.removeEventListener("pointermove", move);
      spot.removeEventListener("pointerup", end);
      spot.removeEventListener("pointercancel", end);
      if (event.type === "pointercancel") spot.setAttribute("transform", pickupTransform(start.position, start.angle));
      else if (moved.position !== undefined || moved.angle !== undefined) place(moved);
    };
    spot.setPointerCapture(down.pointerId);
    spot.addEventListener("pointermove", move);
    spot.addEventListener("pointerup", end);
    spot.addEventListener("pointercancel", end);
  });
}
