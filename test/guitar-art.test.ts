import { describe, expect, it } from "vitest";
import { guitarSvg, pickupArt } from "../src/app/guitar-art";
import { BODIES, PICKUPS } from "../src/editor/catalog";

const pickups = [0, 1, 2].map(() => ({ name: "Lester Neck", position: 3, angle: 0, on: true, selected: false }));
const body = (name?: string) => guitarSvg(name, pickups, false).replace(/aria-label="[^"]*"/, "");

describe("the drawings", () => {
  it("cover every body, each looking different", () => {
    expect(new Set(BODIES.map((part) => body(part.name))).size).toBe(BODIES.length);
  });

  it("cover every pickup", () => {
    const unknown = pickupArt("Something else");
    expect(PICKUPS.filter((part) => pickupArt(part.name) === unknown)).toEqual([]);
  });

  it("still show a guitar when the body isn't known", () => {
    expect(body(undefined)).toBe(body("Neutral Body"));
  });

  it("double the strings for a 12-string", () => {
    const strings = (twelve: boolean) => guitarSvg("Spank", pickups, twelve).match(/art-string/g)!.length;
    expect([strings(false), strings(true)]).toEqual([6, 12]);
  });
});
