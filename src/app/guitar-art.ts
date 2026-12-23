/**
 * Original drawings of the modelled guitars. They suggest each kind of
 * instrument and are not copies of Line 6's pictures. Users who opened their own
 * Workbench HD file see its photos in the same places instead. Everything is SVG in one
 * 320 x 440 space with the neck at the top and the low E string on the left.
 */
import { LIMITS, PICKUP_NAMES, STRING_NAMES, clamp } from "../editor/settings";
import type { Photo, Photos } from "./photos";

/** An outline point. `true` makes a sharp corner there, otherwise it is rounded. */
type Point = readonly [x: number, y: number, corner?: true];

const WIDTH = 320;
const HEIGHT = 440;
const CENTER = WIDTH / 2;

/** A closed curve through points given left of the neck first, clockwise from below the body up. */
function outline(points: readonly Point[]): string {
  const at = (i: number) => points[(i + points.length) % points.length]!;
  const xy = (x: number, y: number) => `${Math.round((CENTER + x) * 10) / 10} ${Math.round(y * 10) / 10}`;
  // Catmull-Rom: each point's tangent follows its neighbours.
  const pull = (i: number, side: 1 | -1): [number, number] => {
    const [x, y, corner] = at(i);
    if (corner) return [x, y];
    const [bx, by] = at(i - 1);
    const [ax, ay] = at(i + 1);
    return [x + (side * (ax - bx)) / 6, y + (side * (ay - by)) / 6];
  };
  const curves = points.map((_, i) => {
    const [x, y] = at(i + 1);
    return `C${xy(...pull(i, 1))} ${xy(...pull(i + 1, -1))} ${xy(x, y)}`;
  });
  return `M${xy(at(0)[0], at(0)[1])}${curves.join("")}Z`;
}

/** Both sides of a symmetrical body, from its right half listed top to bottom. */
function mirrored(right: readonly Point[]): string {
  const left = right.filter(([x]) => x !== 0).map(([x, y, corner]): Point => (corner ? [-x, y, corner] : [-x, y]));
  return outline([...right, ...left.reverse()]);
}

const SHAPES = {
  singleCut: outline([
    [20, 172, true], [40, 170], [58, 152], [80, 137], [101, 148], [106, 178], [96, 222], [106, 265], [126, 320], [116, 382], [62, 415], [0, 420],
    [-62, 415], [-116, 382], [-126, 320], [-106, 265], [-97, 215], [-110, 165], [-98, 128], [-60, 113], [-20, 120, true],
  ]),
  doubleCut: outline([
    [19, 172, true], [48, 150], [72, 115], [94, 112], [101, 148], [91, 205], [102, 258], [127, 316], [120, 375], [64, 413], [0, 419],
    [-62, 418], [-118, 385], [-130, 325], [-106, 265], [-94, 205], [-108, 142], [-106, 92], [-84, 80], [-58, 112], [-38, 146], [-19, 156, true],
  ]),
  carvedCut: outline([
    [20, 176, true], [36, 176], [58, 150], [88, 135], [108, 152], [107, 187], [97, 224], [108, 262], [133, 320], [124, 385], [66, 420], [0, 425],
    [-66, 420], [-124, 385], [-134, 320], [-108, 262], [-99, 215], [-116, 162], [-99, 119], [-56, 106], [-20, 122, true],
  ]),
  offset: outline([
    [19, 168, true], [44, 148], [62, 106], [88, 82], [110, 104], [102, 152], [86, 214], [94, 268], [124, 342], [114, 404], [50, 426], [-20, 420],
    [-72, 414], [-122, 402], [-130, 352], [-102, 288], [-84, 230], [-94, 184], [-84, 150], [-52, 140], [-19, 150, true],
  ]),
  twinCut: mirrored([
    [20, 164, true], [44, 134], [74, 105], [106, 109], [117, 146], [102, 206], [116, 256], [145, 316], [133, 385], [72, 421], [0, 427],
  ]),
  shortHorn: mirrored([
    [19, 172, true], [40, 156], [58, 130], [84, 124], [99, 152], [88, 210], [99, 262], [122, 324], [112, 385], [60, 416], [0, 420],
  ]),
  crescent: outline([
    [20, 172, true], [48, 160], [74, 132], [96, 106], [115, 116], [108, 160], [101, 208], [116, 260], [138, 325], [124, 388], [62, 419], [0, 422],
    [-62, 419], [-124, 388], [-138, 325], [-116, 260], [-102, 200], [-112, 140], [-118, 92], [-100, 84], [-76, 116], [-50, 154], [-20, 168, true],
  ]),
  archtop: outline([
    [20, 176, true], [38, 172], [60, 150], [90, 140], [114, 155], [114, 190], [105, 226], [119, 264], [149, 326], [137, 393], [72, 428], [0, 433],
    [-72, 428], [-137, 393], [-149, 326], [-119, 264], [-108, 214], [-125, 160], [-107, 119], [-60, 108], [-20, 122, true],
  ]),
  dreadnought: mirrored([[20, 124, true], [64, 116], [106, 128], [119, 170], [106, 226], [116, 276], [139, 334], [130, 396], [72, 428], [0, 432]]),
  parlor: mirrored([[20, 150, true], [54, 141], [88, 155], [98, 190], [82, 236], [98, 284], [123, 336], [111, 396], [60, 425], [0, 429]]),
  jumbo: mirrored([[20, 124, true], [66, 110], [111, 126], [122, 170], [96, 226], [122, 280], [151, 338], [135, 402], [74, 432], [0, 436]]),
  sitar: outline([
    [20, 178, true], [50, 160], [78, 130], [104, 134], [108, 170], [94, 214], [103, 262], [127, 330], [117, 394], [62, 420], [0, 408],
    [-62, 420], [-117, 394], [-127, 330], [-103, 262], [-94, 205], [-112, 142], [-98, 108], [-54, 124], [-20, 160, true],
  ]),
  banjo: `M${CENTER} 164a130 130 0 1 1 0 260a130 130 0 1 1 0 -260Z`,
} as const;

type Shape = keyof typeof SHAPES;
type Finish = keyof typeof FINISHES;
interface Look {
  shape: Shape;
  finish: Finish;
  /** The pale line around the edge. */
  binding?: true;
  /** What is cut into or laid on the top. */
  top?: "f-holes" | "sound-hole" | "slash" | "cone" | "three-cones" | "drones" | "drum";
  guard?: "wide" | "small";
  guardColor?: string;
}

/** Gradients from the middle of the body to its edge. */
const FINISHES = {
  butterscotch: ["#eebf6b", "#dca24a", "#c4853a"],
  sunburst: ["#e9a23b", "#a4481d", "#2a1611"],
  tobacco: ["#d08a3e", "#7c4522", "#2b1a12"],
  honey: ["#f0ad4c", "#cf6a2e", "#93291f"],
  cherry: ["#c0392f", "#96201f", "#6d1518"],
  yellow: ["#f2dc8d", "#e6c869", "#cfa94c"],
  orange: ["#f09040", "#de6e25", "#b9521a"],
  black: ["#4a4c50", "#27282b", "#151618"],
  fire: ["#f0b04f", "#d5552c", "#8e1c1c"],
  spruce: ["#f3d9a6", "#e8c488", "#d3a566"],
  amber: ["#eec47c", "#d99a4e", "#9b5c29"],
  mahogany: ["#a9643b", "#82452a", "#56291b"],
  copper: ["#d28a5d", "#ad6240", "#7c4029"],
  steel: ["#eceef0", "#b9bec4", "#858b93"],
  parchment: ["#fbf6e8", "#f1e8d2", "#ddd0b2"],
  slate: ["#93a1ab", "#768591", "#5a6872"],
} as const;

const PLAIN: Look = { shape: "doubleCut", finish: "slate" };

const LOOKS: Record<string, Look> = {
  "Neutral Body": PLAIN,
  "T-Model Custom": { shape: "singleCut", finish: "butterscotch", guard: "wide", guardColor: "#26272a" },
  Spank: { shape: "doubleCut", finish: "sunburst", guard: "wide", guardColor: "#f3efe2" },
  "Lester Flametop": { shape: "carvedCut", finish: "honey", binding: true, guard: "small", guardColor: "#f0e3c0" },
  "Special Bird": { shape: "offset", finish: "tobacco", guard: "small", guardColor: "#f3efe2" },
  "Special Special": { shape: "carvedCut", finish: "yellow", guard: "small", guardColor: "#2b2422" },
  "R-Billy G-Brand": { shape: "archtop", finish: "orange", binding: true, top: "f-holes", guard: "small", guardColor: "#d9b45c" },
  "R-Billy Jetliner": { shape: "carvedCut", finish: "black", binding: true, guard: "small", guardColor: "#c9ccd1" },
  "Chime FullCircle": { shape: "crescent", finish: "fire", binding: true, top: "slash", guard: "small", guardColor: "#f7f4ec" },
  "Chime FullCircle-12": { shape: "crescent", finish: "amber", binding: true, top: "slash", guard: "small", guardColor: "#f7f4ec" },
  "Semi BluesKing": { shape: "twinCut", finish: "cherry", binding: true, top: "f-holes", guard: "small", guardColor: "#1e1d1e" },
  "Semi Pokerface": { shape: "twinCut", finish: "sunburst", binding: true, top: "f-holes", guard: "small", guardColor: "#f3efe2" },
  "Jazz Seventy Five": { shape: "archtop", finish: "sunburst", binding: true, top: "f-holes", guard: "small", guardColor: "#1e1d1e" },
  "Jazz Super Four": { shape: "archtop", finish: "amber", binding: true, top: "f-holes", guard: "small", guardColor: "#6b3a22" },
  "Acoustic D": { shape: "dreadnought", finish: "spruce", binding: true, top: "sound-hole", guard: "small", guardColor: "#2b1d18" },
  "Acoustic D12": { shape: "dreadnought", finish: "amber", binding: true, top: "sound-hole", guard: "small", guardColor: "#2b1d18" },
  "Acoustic 0": { shape: "parlor", finish: "mahogany", top: "sound-hole" },
  "Acoustic G12": { shape: "jumbo", finish: "spruce", binding: true, top: "sound-hole", guard: "small", guardColor: "#5b2c1b" },
  "Acoustic J": { shape: "jumbo", finish: "tobacco", binding: true, top: "sound-hole", guard: "small", guardColor: "#4a2218" },
  "Masonite Plank": { shape: "shortHorn", finish: "copper", guard: "wide", guardColor: "#f6f3ea" },
  "Resonator Biscuit Bridge": { shape: "parlor", finish: "tobacco", binding: true, top: "cone" },
  "Electric Sitar": { shape: "sitar", finish: "copper", top: "drones" },
  "Lester's Banjo": { shape: "banjo", finish: "parchment", top: "drum" },
  "Tricone Resonator": { shape: "parlor", finish: "steel", top: "three-cones" },
};

function escape(text: string): string {
  return text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

const mesh = (x: number, y: number, r: number) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#art-metal)" stroke="#5e636a"/>` +
  [0.78, 0.56, 0.34].map((k) => `<circle cx="${x}" cy="${y}" r="${r * k}" fill="none" stroke="#6d737b" stroke-width="1.5" stroke-dasharray="${r * 0.12} ${r * 0.09}"/>`).join("");

const F_HOLE = "M0 -34c-8 -5 -15 3 -9 9c4 3 9 0 8 -4c7 12 -9 34 -4 52c3 12 16 12 17 3c0 -6 -8 -8 -10 -2c-6 -12 9 -36 2 -54Z";

const TOPS: Record<NonNullable<Look["top"]>, string> = {
  "f-holes": [-1, 1]
    .map((side) => `<path d="${F_HOLE}" transform="translate(${CENTER + side * 84} 302) scale(${side} 1)" fill="#17100d"/>`)
    .join(""),
  "sound-hole":
    `<circle cx="160" cy="226" r="42" fill="none" stroke="#3a251a" stroke-width="1.5"/>` +
    `<circle cx="160" cy="226" r="38" fill="none" stroke="#fff3" stroke-width="4"/><circle cx="160" cy="226" r="33" fill="#1c1310"/>`,
  slash: `<path d="M66 214c10 14 14 36 5 66c-11 -14 -16 -44 -5 -66Z" fill="#17100d"/>`,
  cone: mesh(160, 314, 74) + mesh(104, 192, 17) + mesh(216, 192, 17),
  "three-cones": mesh(160, 262, 34) + mesh(116, 338, 40) + mesh(204, 338, 40),
  drones:
    `<path d="M212 196l22 8l16 110l-24 8Z" fill="#241a16" stroke="#0006"/>` +
    [0, 1, 2, 3, 4].map((i) => `<path d="M${215 + i * 3.6} ${200 + i}l14 116" stroke="#e8e4da" stroke-width=".8"/>`).join(""),
  drum:
    `<circle cx="160" cy="294" r="124" fill="none" stroke="#a9aeb5" stroke-width="10"/><circle cx="160" cy="294" r="118" fill="none" stroke="#6b7078"/>` +
    Array.from({ length: 24 }, (_, i) => {
      const angle = (i / 24) * 2 * Math.PI;
      return `<circle cx="${(160 + 124 * Math.cos(angle)).toFixed(1)}" cy="${(294 + 124 * Math.sin(angle)).toFixed(1)}" r="3.4" fill="#eef0f2" stroke="#6b7078"/>`;
    }).join(""),
};

/** Pickguards that follow the shape of one body. */
const WIDE_GUARDS: Partial<Record<Shape, string>> = {
  singleCut: outline([
    [22, 178, true], [44, 174], [68, 158], [88, 172], [84, 208], [78, 244], [58, 262], [24, 256], [-20, 260], [-58, 254], [-74, 224], [-72, 188], [-52, 170], [-22, 178, true],
  ]),
  doubleCut: outline([
    [22, 180, true], [44, 174], [66, 156], [84, 152], [82, 192], [74, 236], [82, 286], [96, 336], [84, 366], [58, 352], [30, 322], [-10, 310], [-52, 306], [-76, 284], [-80, 236], [-80, 180], [-84, 126], [-64, 148], [-44, 172], [-22, 180, true],
  ]),
  shortHorn: outline([
    [22, 180, true], [48, 170], [70, 150], [84, 166], [74, 214], [78, 262], [92, 312], [80, 336], [54, 318], [28, 288], [-20, 274], [-64, 270], [-80, 244], [-76, 206], [-84, 166], [-70, 150], [-48, 170], [-22, 180, true],
  ]),
};
const SMALL_GUARD = "M186 214C204 206 222 212 230 224C228 250 238 270 232 292C222 304 204 306 194 298C190 270 184 240 186 214Z";
const ACOUSTIC_GUARD = "M196 238C214 236 228 252 234 274C240 296 228 306 214 300C204 288 200 274 186 260C192 254 196 246 196 238Z";

/** Every string pair drawn once, or twice for a 12-string. */
function stringLines(top: number, bottom: number, twelve: boolean): string {
  return STRING_NAMES.map((_, i) => {
    const line = (shift: number, width: number) =>
      `<path d="M${147.5 + i * 5 + shift} ${top}L${142 + i * 7.2 + shift} ${bottom}" stroke="url(#art-string)" stroke-width="${width}"/>`;
    const width = 1.9 - i * 0.22;
    return twelve ? line(-1.1, width * 0.8) + line(1.3, 0.7) : line(0, width);
  }).join("");
}

function neck(end: number): string {
  const frets = [14, 32, 49, 65, 80, 94, 107, 119, 130.5, 141.5, 152, 162, 171.5].filter((y) => y < end - 5);
  const dots = [40, 72.5, 100.5].map((y) => `<circle cx="160" cy="${y}" r="3" fill="#e9e3d3"/>`).join("");
  return (
    `<path d="M143.5 -4H176.5L179 ${end}H141Z" fill="url(#art-board)" stroke="#120c0a"/>` +
    frets.map((y) => `<path d="M${143.4 - y / 78} ${y}H${176.6 + y / 78}" stroke="#c9c4b8" stroke-width="1.6"/>`).join("") +
    dots
  );
}

const BRIDGE_Y = 344;

function bridge(look: Look): string {
  if (look.top === "sound-hole") {
    return `<path d="M108 338q8 -6 24 -6h56q16 0 24 6v10q-8 6 -24 6h-56q-16 0 -24 -6Z" fill="#241611"/><rect x="136" y="339" width="48" height="3" rx="1.5" fill="#f3ecda"/>`;
  }
  const saddles = STRING_NAMES.map((_, i) => `<rect x="${139 + i * 7.2}" y="${BRIDGE_Y - 5}" width="6" height="10" rx="1" fill="#e4e7ea" stroke="#70757c" stroke-width=".7"/>`);
  return `<rect x="130" y="${BRIDGE_Y - 8}" width="60" height="17" rx="4" fill="url(#art-metal)" stroke="#5e636a"/>${saddles.join("")}`;
}

/** The body with its hardware, but without pickups or strings. */
function bodyLayers(look: Look): string {
  const shape = SHAPES[look.shape];
  const guard = look.guard === "wide" ? WIDE_GUARDS[look.shape] : look.guard && (look.top === "sound-hole" ? ACOUSTIC_GUARD : SMALL_GUARD);
  return (
    `<path d="${shape}" fill="url(#art-${look.finish})" stroke="#1a1310" stroke-width="2"/>` +
    (look.binding ? `<path d="${shape}" fill="none" stroke="#f3e6c4" stroke-width="3.5"/><path d="${shape}" fill="none" stroke="#1a1310" stroke-width="1"/>` : "") +
    (look.top ? TOPS[look.top] : "") +
    (guard ? `<path d="${guard}" fill="${look.guardColor}" stroke="#0005"/>` : "") +
    `<path d="${shape}" fill="url(#art-shine)"/>`
  );
}

/** How a pickup looks, drawn around 0,0 and about 62 wide. */
export function pickupArt(name: string): string {
  const poles = (y: number, fill: string, r = 2.1) => STRING_NAMES.map((_, i) => `<circle cx="${-18 + i * 7.2}" cy="${y}" r="${r}" fill="${fill}" stroke="#0005" stroke-width=".5"/>`).join("");
  const box = (w: number, h: number, r: number, fill: string, stroke = "#0008") =>
    `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}"/>`;
  const metal = "url(#art-metal)";
  const kind = (text: string) => name.includes(text);

  if (kind("Spank")) return box(58, 15, 7.5, "#f6f2e6") + poles(0, "#9aa0a7");
  if (kind("T-Model")) return kind("Neck") ? box(56, 14, 7, metal) : box(66, 28, 3, metal) + box(56, 13, 6.5, "#1d1e20") + poles(0, "#c9cdd2");
  if (kind("Special 90")) return box(62, 24, 4, "#1d1e20") + poles(0, "#c9cdd2");
  if (kind("Dogear 90")) return `<path d="M-42 0L-31 -11H31L42 0L31 11H-31Z" fill="#1d1e20" stroke="#0008"/>` + poles(0, "#c9cdd2");
  if (kind("Semi 90")) return box(62, 24, 4, metal) + poles(0, "#7d838b");
  if (kind("Jazz 90")) return box(62, 24, 4, "#efe4c6") + poles(0, "#8f959c");
  if (kind("Tron")) return box(64, 27, 3, metal) + box(46, 13, 2, "#1d1e20") + poles(0, "#c9cdd2", 2.6);
  if (kind("D'Almond")) return box(64, 26, 3, "#1d1e20") + poles(-6, "#c9cdd2") + STRING_NAMES.map((_, i) => `<rect x="${-20.5 + i * 7.2}" y="1" width="5" height="8" fill="#c9cdd2"/>`).join("");
  if (kind("Toaster")) return box(62, 24, 2, metal) + `<rect x="-26" y="-8" width="52" height="6" rx="1" fill="#1d1e20"/><rect x="-26" y="2" width="52" height="6" rx="1" fill="#1d1e20"/>`;
  if (kind("Lipgloss")) return box(60, 13, 6.5, metal) + `<path d="M-20 -6V6M20 -6V6" stroke="#6b7078"/>`;
  if (kind("Sitar")) return box(60, 13, 6.5, metal) + `<path d="M-23 0H23" stroke="#fff" stroke-width="2" opacity=".7"/>`;
  if (kind("Mini")) return box(62, 19, 3, "#1d1e20") + box(54, 14, 2, metal) + poles(-3.5, "#6b7078", 1.6);
  if (kind("Wide Range")) return box(66, 30, 3, metal) + [0, 1, 2].map((i) => `<circle cx="${-18 + i * 7.2}" cy="-7" r="2.4" fill="#6b7078"/><circle cx="${3.6 + i * 7.2}" cy="7" r="2.4" fill="#6b7078"/>`).join("");
  if (kind("89")) return box(62, 28, 3, "#1d1e20") + `<rect x="-27" y="-11" width="54" height="10" rx="3" fill="#303237"/><rect x="-27" y="1" width="54" height="10" rx="3" fill="#303237"/>` + poles(-6, "#9aa0a7") + poles(6, "#9aa0a7");
  if (kind("Semi Humbucker")) return box(64, 28, 3, "#1d1e20") + box(56, 22, 2, metal) + poles(-6, "#6b7078");
  if (kind("Lester")) return box(64, 28, 3, "#efe4c6") + `<rect x="-27" y="-11" width="54" height="10" rx="2" fill="#1d1e20"/><rect x="-27" y="1" width="54" height="10" rx="2" fill="#f6efdb"/>` + poles(-6, "#c9cdd2") + poles(6, "#8f959c");
  return box(62, 24, 4, "#6b7078"); // not recognised
}

/** Scale of the drawing along the strings. */
export const UNITS_PER_INCH = 21.5;

/**
 * How Workbench HD's photos fit the drawing. Measured from the frets and bridges
 * in them: every top has its bridge and strings in the same place and one scale.
 */
const PHOTO = { unitsPerPixel: UNITS_PER_INCH / 27, centerX: 161.5, bridgeY: 291 };

function photoAt({ url, width, height }: Photo, x: number, y: number): string {
  const size = (pixels: number) => (pixels * PHOTO.unitsPerPixel).toFixed(1);
  return `<image href="${url}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${size(width)}" height="${size(height)}"/>`;
}

/** A photo or drawing of a pickup around 0,0. */
function pickupPicture(name: string, photos: Photos | null): string {
  const photo = photos?.pickups.get(name);
  if (!photo) return pickupArt(name);
  return photoAt(photo, (-photo.width / 2) * PHOTO.unitsPerPixel, (-photo.height / 2) * PHOTO.unitsPerPixel);
}

/** Puts a pickup where its settings say: inches from the bridge, and degrees. A damaged preset can hold any number. */
export function pickupTransform(position: number, angle: number): string {
  const y = BRIDGE_Y - clamp(position, LIMITS.pickupPosition) * UNITS_PER_INCH;
  return `translate(${CENTER} ${y.toFixed(1)}) rotate(${clamp(angle, LIMITS.pickupAngle)})`;
}

const lookOf = (name: string | undefined) => (name === undefined ? undefined : LOOKS[name]) ?? PLAIN;

export interface StagePickup {
  name: string;
  position: number;
  angle: number;
  on: boolean;
  selected: boolean;
}

/** The whole guitar. Each pickup is a button with the id `spot-0` to `spot-2`, and turns by its `.turn` ends. */
export function guitarSvg(bodyName: string | undefined, pickups: readonly StagePickup[], twelve: boolean, photos: Photos | null = null): string {
  const look = lookOf(bodyName);
  const spots = pickups.map((pickup, i) => {
    const label = PICKUP_NAMES[i]!;
    const state = `${label} pickup: ${pickup.name}, ${pickup.on ? "on" : "off"}`;
    return (
      `<g id="spot-${i}" class="spot${pickup.on ? "" : " off"}" role="button" tabindex="0" aria-pressed="${pickup.selected}" aria-label="${escape(state)}" transform="${pickupTransform(pickup.position, pickup.angle)}">` +
      `<title>${escape(state)}</title><g class="part">${pickupPicture(pickup.name, photos)}</g><rect class="ring" x="-46" y="-19" width="92" height="38" rx="8"/>` +
      `<circle class="turn" cx="-46" r="7"/><circle class="turn" cx="46" r="7"/></g>`
    );
  }).join("");
  const open = (viewBox: string) => `<svg viewBox="${viewBox}" class="guitar" role="group" aria-label="${escape(bodyName ?? "Unknown body")}">`;
  const photo = photos?.bodies.get(bodyName ?? "");
  if (photo) {
    const { top, strings } = photo;
    const x = CENTER - PHOTO.centerX * PHOTO.unitsPerPixel;
    const y = BRIDGE_Y - PHOTO.bridgeY * PHOTO.unitsPerPixel;
    const box = [x, y, top.width * PHOTO.unitsPerPixel, top.height * PHOTO.unitsPerPixel].map((n) => n.toFixed(1)).join(" ");
    return `${open(box)}${photoAt(top, x, y)}${spots}<g class="strings">${strings ? photoAt(strings, x, y) : ""}</g></svg>`;
  }
  return (
    open(`0 0 ${WIDTH} ${HEIGHT}`) +
    `<g filter="url(#art-shadow)">${bodyLayers(look)}</g>${neck(look.shape === "banjo" ? 172 : 182)}${bridge(look)}${spots}` +
    `<g class="strings">${stringLines(-4, BRIDGE_Y, twelve)}</g></svg>`
  );
}

const thumbnails = new Map<string, string>();
/** A small body for the row of choices. */
export function bodyThumbnail(name: string, photos: Photos | null): string {
  const whole = photos?.bodies.get(name)?.whole;
  if (whole) return `<img src="${whole.url}" alt="">`;
  let svg = thumbnails.get(name);
  if (svg === undefined) {
    const look = lookOf(name);
    svg = `<svg viewBox="0 60 ${WIDTH} 385" aria-hidden="true">${bodyLayers(look)}${neck(178)}${bridge(look)}</svg>`;
    thumbnails.set(name, svg);
  }
  return svg;
}

export function pickupThumbnail(name: string, photos: Photos | null): string {
  return `<svg viewBox="-46 -18 92 36" aria-hidden="true">${pickupPicture(name, photos)}</svg>`;
}

/** Colours shared by every drawing on the page. Add this to the page once. */
export const ART_DEFINITIONS =
  `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>` +
  Object.entries(FINISHES)
    .map(
      ([name, [inner, middle, edge]]) =>
        `<radialGradient id="art-${name}" gradientUnits="userSpaceOnUse" cx="160" cy="290" r="185"><stop offset=".25" stop-color="${inner}"/><stop offset=".68" stop-color="${middle}"/><stop offset="1" stop-color="${edge}"/></radialGradient>`,
    )
    .join("") +
  `<linearGradient id="art-metal" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#f4f6f7"/><stop offset=".45" stop-color="#b4bac1"/><stop offset=".55" stop-color="#cfd4d9"/><stop offset="1" stop-color="#8b9199"/></linearGradient>` +
  `<linearGradient id="art-string" gradientUnits="userSpaceOnUse" x1="140" y1="0" x2="180" y2="0"><stop stop-color="#d9cba8"/><stop offset="1" stop-color="#eef0f2"/></linearGradient>` +
  `<linearGradient id="art-board" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#33211a"/><stop offset=".5" stop-color="#4a3126"/><stop offset="1" stop-color="#2c1c16"/></linearGradient>` +
  `<linearGradient id="art-shine" x1="0" y1="0" x2="1" y2="1"><stop offset=".1" stop-color="#fff" stop-opacity=".16"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
  `<filter id="art-shadow" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow dx="0" dy="6" stdDeviation="6" flood-opacity=".35"/></filter>` +
  `</defs></svg>`;
