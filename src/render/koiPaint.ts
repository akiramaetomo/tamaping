// The koi's coats, painted in code: the straight fish of `fishBody.ts` from
// above, as colours per texel. Pure, no DOM. Spec: `Koi skins for the Fish`.
//
// Positions are physics radii from the disc centre, nose toward +x. `s` runs
// from the head back, on the scale of the app's fish (nose -1.35, tail 8)
// whatever the form, so a pattern keeps its place on the body. The coat is laid over the whole picture; the
// fish's outline cuts it out (`FishMesh`). All light on the body is the same
// on both sides of the back, because the picture turns with the fish.

import { KOI_COATS, type KoiCoat } from '../sim/koi';
import { seededRandom } from './dotRecipeSkin';
import { CLASSIC_FISH, type FishForm } from './fishBody';
import { clamp01, mix, type Rgb } from './skinPaint';

// The named knobs of the look.
const WHITE: Rgb = [232, 226, 214];
const RED: Rgb = [206, 52, 30];
const BLACK: Rgb = [24, 25, 30];
const GOLD: Rgb = [218, 162, 48];
const ORANGE: Rgb = [226, 104, 30];
const PLATINUM: Rgb = [196, 202, 210];
// A jet-black fish would vanish on the black table: a little lighter than
// the black of the patches, and its scales are edged with light, not dark.
const JET: Rgb = [42, 45, 54];
const WILD_BACK: Rgb = [62, 76, 62];
const WILD_SIDE: Rgb = [128, 138, 104];
// How dark the flanks get, and how light the ridge of the back.
const FLANK_SHADE = 0.42;
const RIDGE_LIGHT = 0.12;
// The same for the metallic coats, and how bright a ginrin scale shines.
const METAL_LIGHT = 0.4;
const GINRIN_LIGHT = 0.6;

const CLASSIC_LENGTH = CLASSIC_FISH.nose + CLASSIC_FISH.tail;
// Where the eyes are (share of the length from the nose, share of the half
// width there), where the scales start and the dorsal fin runs (on `s`). On
// the koi they are read from the photos: eyes at 0.115, the bare head to
// 0.21, the dorsal fin from 0.43 to 0.76.
const CLASSIC_MARKS = { eye: 0.078, eyeSide: 0.75, scales: 0.35, dorsal: [1.1, 4.4] };
const KOI_MARKS = { eye: 0.115, eyeSide: 0.92, scales: 0.61, dorsal: [2.67, 5.76] };

// Coats of one colour with a metal shine.
const METALS: Partial<Record<KoiCoat, Rgb>> = { ogon: GOLD, orange: ORANGE, platinum: PLATINUM };

type Patch = { s: number; y: number; length: number; width: number };
type Marks = { red: Patch[]; gold: Patch[]; black: Patch[]; seed: number; whiteTips: boolean; scales: number };

export type KoiPainter = (x: number, y: number) => Rgb;

// One fish's coat. The same coat and seed always give the same fish.
// `ginrin`: its scales shine one by one, gold on the colours and silver on
// white and black.
export function koiPainter(coat: KoiCoat, seed: number, ginrin = false, form: FishForm = CLASSIC_FISH): KoiPainter {
  const random = seededRandom(seed * 7919 + KOI_COATS.indexOf(coat) * 101 + 1);
  const marks = koiMarks(coat, random, seed);
  const tone = 0.94 + random() * 0.12;
  const length = form.nose + form.tail;
  const { eye: eyeAt, eyeSide, scales, dorsal: dorsalAt } = form === CLASSIC_FISH ? CLASSIC_MARKS : KOI_MARKS;
  marks.scales = scales;
  const eyeY = eyeSide * form.halfWidth(form.nose - eyeAt * length);
  return (x, y) => {
    const s = ((form.nose - x) / length) * CLASSIC_LENGTH - CLASSIC_FISH.nose;
    const half = form.halfWidth(x);
    // Beyond the body's side: a fin. The nose and the tail belong to the body.
    const fin = s > 0.6 && s < 5 && Math.abs(y) > half;
    const side = half > 0.05 ? clamp01(Math.abs(y) / half) : 0;
    let colour = fin ? finColour(coat, marks, s, y, half) : bodyColour(coat, marks, s, y, side);
    if (!fin && ginrin) {
      const scale = scaleAt(s, y, scales);
      const warm = colour[0] > colour[2] * 1.5;
      // Some scales shine, most only a little; the edge between them stays.
      const shine = GINRIN_LIGHT * lattice(scale.id + seed * 977, 5) ** 2.2 * (1 - scale.edge) * scale.on;
      colour = mix(colour, warm ? [255, 226, 150] : [236, 244, 255], shine);
    }
    if (!fin) {
      colour = mix(colour, [0, 0, 0], FLANK_SHADE * side ** 3);
      const ridge = Math.exp(-((y / 0.3) ** 2)) * clamp01((s + 0.6) * 2) * clamp01((6 - s) / 2);
      colour = mix(colour, [255, 250, 235], (METALS[coat] ? METAL_LIGHT : RIDGE_LIGHT) * ridge);
      // The dorsal fin, folded along the back: one thin darker line.
      const dorsal = clamp01((0.07 - Math.abs(y)) * 22) * clamp01((s - dorsalAt[0]) * 3) * clamp01((dorsalAt[1] - s) * 2);
      colour = mix(colour, [30, 28, 26], 0.28 * dorsal);
      // Eyes at the sides of the head.
      const eye = Math.hypot(form.nose - x - eyeAt * length, (Math.abs(y) - eyeY) * 1.2);
      colour = mix(colour, [12, 12, 14], clamp01((0.13 - eye) * 18));
    }
    return [colour[0] * tone, colour[1] * tone, colour[2] * tone];
  };
}

function koiMarks(coat: KoiCoat, random: () => number, seed: number): Marks {
  const between = (low: number, high: number) => low + random() * (high - low);
  const marks: Marks = { red: [], gold: [], black: [], seed, whiteTips: random() < 0.5, scales: 0 };
  if (coat === 'kohaku' || coat === 'four' || coat === 'showa' || coat === 'hiutsuri') {
    // Steps of red down the back, from the head (its nose stays white) to
    // before the tail; now and then a head spot alone (tancho).
    const steps = coat === 'kohaku' && random() < 0.15 ? 1
      // On a black ground the orange runs on to the tail.
      : (coat === 'hiutsuri' ? 4 : 2 + Math.floor(random() * 3));
    let s = -0.55;
    for (let step = 0; step < steps; step += 1) {
      const length = steps === 1 ? 0.42 : between(0.55, 0.95);
      marks.red.push({ s: s + length, y: steps === 1 ? 0 : between(-0.35, 0.35), length, width: steps === 1 ? 0.45 : between(0.75, 1.15) });
      s += length * 2 + between(0.25, 0.6);
    }
  }
  if (coat === 'four') {
    for (let index = 0; index < 3; index += 1) {
      marks.gold.push({ s: between(0.2, 5.4), y: between(-0.6, 0.6), length: between(0.5, 0.9), width: between(0.45, 0.8) });
    }
  }
  if (coat === 'four' || coat === 'showa' || coat === 'shiro' || coat === 'hiutsuri') {
    // Black wraps from the sides over the back, and crosses the head.
    const count = coat === 'four' ? 4 : 5;
    let side = random() < 0.5 ? -1 : 1;
    for (let index = 0; index < count; index += 1) {
      marks.black.push({
        s: index === 0 ? between(-0.7, -0.1) : 0.4 + (index - 1) * 1.45 + between(-0.3, 0.4),
        y: side * between(0.35, 0.95),
        length: between(0.28, 0.6),
        width: between(0.6, 1.05),
      });
      side = -side;
    }
  }
  return marks;
}

function bodyColour(coat: KoiCoat, marks: Marks, s: number, y: number, side: number): Rgb {
  const metal = METALS[coat];
  if (metal) {
    return mix(metal, scalesTint(metal), 0.5 * scaleEdge(s, y, marks.scales));
  }
  if (coat === 'karasu') {
    return mix(JET, [104, 110, 124], 0.5 * scaleEdge(s, y, marks.scales));
  }
  if (coat === 'hiutsuri') {
    // A black ground that shows through between and over the orange.
    const orange = mix(ORANGE, scalesTint(ORANGE), 0.25 * scaleEdge(s, y, marks.scales));
    const ground = mix(BLACK, [70, 74, 84], 0.3 * scaleEdge(s, y, marks.scales));
    const coloured = mix(ground, orange, inPatches(marks.red, marks.seed, s, y));
    return mix(coloured, ground, inPatches(marks.black, marks.seed + 67, s, y));
  }
  if (coat === 'wild') {
    const blotch = noise(s * 1.1 + marks.seed * 3.1, y * 1.6 + 40);
    const base = mix(WILD_BACK, WILD_SIDE, clamp01(side * 1.05 + (blotch - 0.5) * 0.35));
    return mix(base, [26, 34, 30], 0.62 * scaleEdge(s, y, marks.scales));
  }
  let colour = mix(WHITE, scalesTint(WHITE), 0.22 * scaleEdge(s, y, marks.scales));
  colour = mix(colour, GOLD, inPatches(marks.gold, marks.seed + 31, s, y));
  colour = mix(colour, RED, inPatches(marks.red, marks.seed, s, y));
  return mix(colour, BLACK, inPatches(marks.black, marks.seed + 67, s, y));
}

function finColour(coat: KoiCoat, marks: Marks, s: number, y: number, half: number): Rgb {
  const out = Math.abs(y) - half;
  switch (coat) {
    case 'wild':
      return mix([92, 98, 72], [120, 86, 58], clamp01(out));
    case 'ogon':
    case 'orange':
    case 'platinum':
      return mix(METALS[coat]!, [250, 236, 200], 0.5 * clamp01(out));
    case 'karasu':
      return marks.whiteTips ? mix(JET, WHITE, clamp01((out - 0.75) * 5)) : JET;
    case 'hiutsuri':
      return mix(BLACK, ORANGE, clamp01((out - 0.2 + 0.15 * noise(s * 4, y * 4)) * 4));
    case 'kohaku':
      return WHITE;
    // Black at the root of the fin, as a Showa has.
    default:
      return mix(BLACK, WHITE, clamp01((out - 0.3 + 0.15 * noise(s * 4, y * 4)) * 4));
  }
}

const scalesTint = (colour: Rgb) => mix(colour, [60, 48, 34], 0.6);

// 1 inside any patch, 0 outside, with a wavy but crisp edge.
function inPatches(patches: Patch[], seed: number, s: number, y: number) {
  if (patches.length === 0) {
    return 0;
  }
  const wave = (noise(s * 2.1 + seed * 5.3, y * 2.1 + seed) - 0.5) * 0.9
    + (noise(s * 5 + seed, y * 5 + 9) - 0.5) * 0.3;
  let inside = -1;
  for (const patch of patches) {
    inside = Math.max(inside, 1 - Math.hypot((s - patch.s) / patch.length, (y - patch.y) / patch.width) + wave);
  }
  return clamp01(inside * 9 + 0.5);
}

// The net of scales: rows of arcs, each row shifted by half a scale; 1 on a
// scale's back edge. None on the head, and fading at the tail.
function scaleEdge(s: number, y: number, from: number) {
  const scale = scaleAt(s, y, from);
  return scale.edge * scale.on;
}

// The scale at a point: its number, how near its back edge the point is, and
// how strongly scales show there at all.
function scaleAt(s: number, y: number, from: number) {
  const size = 0.34;
  const on = clamp01((s - from) * 4) * clamp01((6.2 - s) * 1.5);
  if (on <= 0) {
    return { id: 0, edge: 0, on: 0 };
  }
  let edge = 0;
  let id = 0;
  const row = Math.floor(s / (size * 0.5));
  for (let index = row - 2; index <= row; index += 1) {
    const centre = (Math.round(y / size - (index & 1) * 0.5) + (index & 1) * 0.5) * size;
    const reach = Math.hypot(s - index * size * 0.5, y - centre) / (size * 0.62);
    // The frontmost scale that covers the point hides the ones behind.
    if (reach <= 1) {
      edge = clamp01((reach - 0.68) / 0.3);
      id = index * 64 + Math.round((centre / size) * 2);
      break;
    }
  }
  return { id, edge, on };
}

// Smooth value noise, 0 to 1.
function noise(x: number, y: number) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const top = lattice(x0, y0) * (1 - u) + lattice(x0 + 1, y0) * u;
  const bottom = lattice(x0, y0 + 1) * (1 - u) + lattice(x0 + 1, y0 + 1) * u;
  return top * (1 - v) + bottom * v;
}

function lattice(x: number, y: number) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}
