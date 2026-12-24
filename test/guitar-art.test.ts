import { describe, expect, it } from "vitest";
import { guitarSvg, pickupArt } from "../src/app/guitar-art";
import { readPhotos } from "../src/app/photos";
import { BODIES, PICKUPS } from "../src/editor/catalog";
import { soundFile } from "./workbench-fixture";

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

describe("the pictures in the user's own Workbench HD file", () => {
  /** Only the start of a picture: 322 x 355, in black. */
  const picture = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 66, 0, 0, 1, 99];

  it("take the place of the drawings", () => {
    const photos = readPhotos(soundFile(undefined, picture));
    expect([...photos.bodies.keys()]).toEqual(BODIES.map((part) => part.name));
    expect(new Set(photos.pickups.keys())).toEqual(new Set(PICKUPS.map((part) => part.name)));
    expect(photos.bodies.get("Spank")!.top).toMatchObject({ width: 322, height: 355 });
    const svg = guitarSvg("Spank", pickups, false, photos);
    expect(svg.match(/<image /g)).toHaveLength(5); // the body, three pickups and the strings
    expect(svg.match(/id="spot-/g)).toHaveLength(3); // still there to drag
  });

  it("are left out when they can't be used, which keeps the drawings", () => {
    const photos = readPhotos(soundFile());
    expect([photos.bodies.size, photos.pickups.size]).toEqual([0, 0]);
    expect(guitarSvg("Spank", pickups, false, photos)).toBe(guitarSvg("Spank", pickups, false));
  });
});
