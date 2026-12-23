/**
 * The pictures in the user's own copy of Workbench HD (WB2Base.ast). They belong
 * to Line 6, so they stay on the user's computer and are never part of this
 * project. Without them, guitar-art.ts has drawings of its own.
 */
import { BODIES, PICKUPS } from "../editor/catalog";
import { modelRecords } from "../editor/sound-library";

export interface Photo {
  readonly url: string;
  readonly width: number;
  readonly height: number;
}
export interface BodyPhotos {
  /** The top from the end of the neck to the bridge, without pickups. */
  readonly top: Photo;
  /** The strings alone, to go over the pickups. Acoustic guitars have them in `top`. */
  readonly strings: Photo | null;
  /** The whole guitar, with nothing behind it. */
  readonly whole: Photo | null;
}
/** By built-in name. */
export interface Photos {
  readonly bodies: ReadonlyMap<string, BodyPhotos>;
  readonly pickups: ReadonlyMap<string, Photo>;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function photo(data: Uint8Array | undefined): Photo | null {
  if (!data || data.length < 24 || PNG.some((byte, i) => data[i] !== byte)) return null;
  const view = new DataView(data.buffer, data.byteOffset);
  const url = URL.createObjectURL(new Blob([data.slice()], { type: "image/png" }));
  return { url, width: view.getUint32(16), height: view.getUint32(20) };
}

/** Anything without a usable picture is left out, and keeps its drawing. */
export function readPhotos(file: Uint8Array): Photos {
  const records = modelRecords(file);
  const bodies = new Map<string, BodyPhotos>();
  for (const { workbenchId, name } of BODIES) {
    const record = records.get(workbenchId);
    const top = photo(record?.get("IMGE"));
    if (top) bodies.set(name, { top, strings: photo(record?.get("IMGS")), whole: photo(record?.get("IMGP")) });
  }
  const pickups = new Map<string, Photo>();
  for (const { workbenchId, name } of PICKUPS) {
    const picture = photo(records.get(workbenchId)?.get("IMGE"));
    if (picture) pickups.set(name, picture);
  }
  return { bodies, pickups };
}

/** Frees the memory of pictures that are no longer shown. */
export function releasePhotos({ bodies, pickups }: Photos): void {
  const all = [...pickups.values(), ...[...bodies.values()].flatMap((body) => [body.top, body.strings, body.whole])];
  for (const picture of all) if (picture) URL.revokeObjectURL(picture.url);
}
