// A larva seen from above, drawn on a 2D canvas along the joints of
// `sim/softCrowd.ts`: a pale, ringed body, a darker head, a wave of
// shortening that runs from the tail to the head, and for the one lying on
// top, a shadow and a slightly larger body. Look only. Spec: `Proposed: soft
// creatures that crawl over each other`.
//
// Two forms, so they can be compared on the trial page:
// - `round`, the first: from general knowledge of top-view larvae (silkworm,
//   caterpillar, maggot), a round nose and a slightly narrower tail.
// - `slender`, the second (2026-12-19): from the user's look at videos of
//   maggots (about 7 times as long as wide; the head narrow and round, its
//   dark mouthparts showing as a dark half circle) and from descriptions of
//   their crawling (the wave of shortening runs through the trunk; the head
//   reaches forward, it does not bunch). Its own build in the simulation,
//   `SLENDER_BODY`, so bodies touch where they are drawn.
// - `long`, the third (2026-12-20), toward snakes and parasites: the
//   `slender` look on a body twice as long (`LONG_BODY`, about 13 times as
//   long as wide); head, tail, rings and the squirm's waves keep their size
//   in radii, so there are twice as many along it.
// - `thin`, the fourth (2026-12-20): the long body at half the width
//   (`THIN_BODY`, about 26 to 1), for the smooth skins.
// - `thread`, the fifth (2026-12-25): the thin body twice as long
//   (`THREAD_BODY`, about 52 to 1). Drawn as `thin`, its marks at the same
//   size (twice as many rings, segments, dashes and blotches) and its ends
//   as long as `thin`'s in radii.
//
// Three skins (2026-12-20; spec `Proposed: step 2, a smooth parasite skin
// and a snake skin`), each on any form:
// - `larva`: the pale, ringed body above.
// - `parasite`: from `Anisakis` larvae (about 13 mm long, 0.5 mm wide,
//   coiled in fish; a whitish body with the gut showing through, a blunt
//   head, a short cone at the tail): milky white and slightly translucent,
//   no rings, a faint gut line, both ends tapering, a thin wet line.
// - `snake`: head, trunk and a tapering tail; three patterns, `plain` (a
//   rat snake, olive), `stripes` (three dark lines on yellow-brown; the
//   Japanese striped snake has four, but four blur into one on a thin body) and `blotches` (paired dark coins with lighter
//   centres on grey-brown, as a mamushi).
// - `caterpillar` (2026-12-20; spec `Proposed: the soft creatures in the
//   app`): the small white butterfly's green caterpillar (`Pieris rapae`,
//   about 25 mm long, 7 to 8 times as long as wide), from descriptions:
//   velvety green (fine short hairs, so no shine), a thin faint yellow
//   line down the back, a row of short yellow dashes along each side, one
//   a segment, and a small round green head. The tiny dark dots some
//   descriptions mention are too small to show at this size.

import { vectorLength } from '../sim/vectorLength';
import { LONG_BODY, SLENDER_BODY, STOUT_BODY, THIN_BODY, THREAD_BODY, type SoftBody } from '../sim/softCrowd';

// Named knobs of the look.
// The nose lies this far (radii) in front of the head's centre.
export const LARVA_NOSE = 0.9;
// Half-width of the body at its widest (radii).
export const LARVA_WIDTH = 0.82;
// Rings across the body.
export const LARVA_RINGS = 11;
// The squirm: a wave of shortening from tail to head (its phase comes from
// the simulation, `SoftCrowd.squirm`), how much the rings bunch (0 to 1) and
// how much a bunched part swells.
export const SQUIRM_BUNCH = 0.35;
export const SQUIRM_SWELL = 0.12;
// The one on top: shadow offset and blur (radii), shadow strength, and how
// much larger it is drawn.
export const TOP_SHADOW_OFFSET = 0.3;
export const TOP_SHADOW_BLUR = 0.7;
export const TOP_SHADOW_ALPHA = 0.6;
export const TOP_GROW = 0.07;
// The `slender` form: half-width (radii), the head's width (share of the
// body's) and how far back it widens (share of the length), the front
// share that only reaches forward in the squirm, never bunches, and how
// much the rings bunch (0 to 1; the swell follows from the volume).
export const SLENDER_WIDTH = 0.5;
export const SLENDER_HEAD = 0.72;
export const SLENDER_NECK = 0.12;
export const SLENDER_REACH = 0.2;
export const SLENDER_BUNCH = 0.32;

// The parasite: how opaque its body is (a body lying below shows faintly).
export const PARASITE_ALPHA = 0.8;
// The snake: the head's share of the length and its width (share of the
// trunk's), and the tail's share. At 26 to 1 a head of 6% is about 1.2
// times as long as wide, as a real one is.
export const SNAKE_HEAD = 0.06;
export const SNAKE_HEAD_WIDTH = 1.3;
export const SNAKE_TAIL = 0.15;
// The green caterpillar: segments behind the head on a `slender` length,
// how far out the side dashes lie (share of the half-width) and how much
// of a segment each dash covers.
export const CATERPILLAR_SEGMENTS = 12;
export const CATERPILLAR_DASH_OFF = 0.74;
export const CATERPILLAR_DASH = 0.45;

// Samples along a body: enough for the `long` form's two squirm waves and
// the snake's head. The `thread` form, twice as long, takes twice as many,
// so a sample covers the same length as on `thin`. Helpers below read the
// count from the length of the arrays they are given.
const SAMPLES_OF: Record<LarvaForm, number> = { round: 120, slender: 120, long: 120, thin: 120, thread: 240 };

export type LarvaLook = {
  // The squirm's phase (rad), as the simulation holds it.
  squirm: number;
  // 0 to 1: how much the "lying on top" marks show.
  lift: number;
  shadow: boolean;
  grow: boolean;
  // Device pixels per CSS pixel: shadows ignore the canvas transform.
  pixelRatio: number;
  // Body colour, as `r, g, b`.
  tone: readonly [number, number, number];
  // Which form; `slender` when left out.
  form?: LarvaForm;
  // Row `波打ち`: whether the squirm shows (the rings bunch); left out: yes.
  // Off, the body is drawn at rest; the phase still runs in the simulation.
  waves?: boolean;
  // Which skin; `larva` when left out.
  skin?: LarvaSkin;
  // The snake's pattern; `plain` when left out.
  pattern?: SnakePattern;
  // Which marks to paint; `all` when left out. The GPU mesh paints its
  // picture in two layers: `body` (the fill, the outline and every mark
  // that is a share of the body's colour; tinted per body) and `marks`
  // (only the marks in a fixed colour: the caterpillar's yellow lines and
  // its back's light, the parasite's white lines, the snake's sheen and
  // eyes; not tinted). The larva keeps its light band in `body`.
  layer?: PaintLayer;
};

export type PaintLayer = 'all' | 'body' | 'marks';

// How the dots' crawlers are drawn (`?crawldraw=`). Default `gl` since
// 2026-12-26 (spec `Proposed: the GPU drawing of the crawlers as the
// default`); `shared` and `legacy` stay as comparison switches.
// `shared` (2026-12-26): the outline takes a corner about every
// `OUTLINE_STEP_PX` device pixels instead of at every sample (the cost of
// a fill, clip or stroke grows with its corners); a body drawn in one piece
// fills, clips and strokes one outline; the larva's rings are one stroke.
// Pixel for pixel the same at 3 device pixels per unit; below, edges move
// by less than a pixel. `legacy`: every sample, a path per use, a stroke
// per ring. Measured on the phone:
// `docs/perf-results/2026-12-26-crawlers-phone.md`.
// `gl` (2026-12-26, built as a trial; spec `Proposed: the crawlers drawn
// on the GPU, a trial`): skin `Larva` on the dots is drawn by
// `crawlerMesh.ts`; since 2026-12-26 also `Caterpillar`, `Snake` and
// `Parasite` (spec `Proposed: `Caterpillar`, `Snake` and `Parasite` drawn
// on the GPU`), and since 2026-12-27 `Plain`, its rings below `Rim %` 100
// included (spec `Proposed: the rings cut out on the GPU`). The Ball's
// crawler is always drawn here, as with `shared`.
export type CrawlerDrawing = 'shared' | 'legacy' | 'gl';
let crawlerDrawing: CrawlerDrawing = 'gl';

export function setCrawlerDrawing(drawing: CrawlerDrawing) {
  crawlerDrawing = drawing;
}

export function getCrawlerDrawing(): CrawlerDrawing {
  return crawlerDrawing;
}

export function crawlerDrawingFromParams(params: URLSearchParams): CrawlerDrawing {
  const value = params.get('crawldraw')?.trim().toLowerCase();
  return value === 'legacy' || value === 'shared' ? value : 'gl';
}

export type LarvaForm = 'round' | 'slender' | 'long' | 'thin' | 'thread';
export type LarvaSkin = 'larva' | 'parasite' | 'snake' | 'caterpillar';
export type SnakePattern = 'plain' | 'stripes' | 'blotches';

// Each form's build in the simulation, and how far the nose lies in front
// of the head joint (radii).
export const LARVA_BODY: Record<LarvaForm, SoftBody> = { round: STOUT_BODY, slender: SLENDER_BODY, long: LONG_BODY, thin: THIN_BODY, thread: THREAD_BODY };
const NOSE: Record<LarvaForm, number> = { round: LARVA_NOSE, slender: 0.15, long: 0.15, thin: 0.15, thread: 0.15 };
// How many `slender` lengths a form drawn in the `slender` way is long.
const ALONG: Record<LarvaForm, number> = { round: 1, slender: 1, long: 2, thin: 2, thread: 4 };
// Each form's width against the `slender` one (the smooth skins on `round`
// take its larger width).
const WIDE: Record<LarvaForm, number> = { round: LARVA_WIDTH / SLENDER_WIDTH, slender: 1, long: 1, thin: 0.5, thread: 0.5 };
// The ends of the smooth skins (the parasite's tapers, the snake's head and
// tail, the caterpillar's head and fades) as a share of the length, against
// the other forms: on `thread` half the share, so they keep `thin`'s length
// in radii.
const ENDS: Record<LarvaForm, number> = { round: 1, slender: 1, long: 1, thin: 1, thread: 0.5 };

// Each skin's own colour, a little different for each body (`random`, 0
// to 1): the larva pale cream, the parasite milky white, the caterpillar a
// velvety green, the snake by its pattern (olive, yellow-brown,
// grey-brown). Shared by the trial page and the app.
const SNAKE_TONE: Record<SnakePattern, [number, number, number]> = {
  plain: [104, 116, 78],
  stripes: [200, 172, 112],
  blotches: [156, 134, 106],
};

export function larvaTone(skin: LarvaSkin, pattern: SnakePattern, random: () => number): [number, number, number] {
  if (skin === 'parasite') {
    const shade = 0.93 + random() * 0.07;
    return [Math.round(240 * shade), Math.round(236 * shade), Math.round(226 * shade)];
  }
  if (skin === 'caterpillar') {
    // A velvety green, some a little yellower.
    const shade = 0.9 + random() * 0.15;
    const yellow = random() * 18;
    return [Math.round((108 + yellow) * shade), Math.round(156 * shade), Math.round(70 * shade)];
  }
  if (skin === 'snake') {
    const shade = 0.85 + random() * 0.25;
    return SNAKE_TONE[pattern].map((c) => Math.min(Math.round(c * shade), 255)) as [number, number, number];
  }
  const shade = 0.9 + random() * 0.1;
  const warm = random() * 14;
  return [Math.round(236 * shade), Math.round((226 - warm * 0.4) * shade), Math.round((200 - warm) * shade)];
}

// The brightest tone `larvaTone` can give each skin, channel by channel:
// the GPU mesh paints its picture at this tone and tints each body by its
// own tone over it, so every tint is at most 1 (spec `Proposed:
// `Caterpillar`, `Snake` and `Parasite` drawn on the GPU`).
export function larvaReferenceTone(skin: LarvaSkin, pattern: SnakePattern): [number, number, number] {
  if (skin === 'parasite') return [240, 236, 226];
  if (skin === 'caterpillar') return [Math.round((108 + 18) * 1.05), Math.round(156 * 1.05), Math.round(70 * 1.05)];
  if (skin === 'snake') return SNAKE_TONE[pattern].map((c) => Math.min(Math.round(c * 1.1), 255)) as [number, number, number];
  return [236, 226, 200];
}

// Half-width along the body, `u` from nose (0) to tail (1), in radii.
// Nearly even, rounded at the nose, a little narrower toward the tail.
export function larvaWidth(u: number) {
  const nose = u < 0.1 ? Math.sqrt(1 - ((0.1 - u) / 0.1) ** 2) : 1;
  const neck = 0.84 + 0.16 * smooth((u - 0.06) / 0.14);
  const tail = 1 - 0.32 * smooth((u - 0.7) / 0.3);
  return LARVA_WIDTH * nose * neck * tail;
}

// The `slender` form: a narrower round head, an even body, a blunt tail.
// `along`: the body's length in `slender` lengths (head and tail keep
// their size).
export function slenderWidth(u: number, along = 1) {
  const head = SLENDER_HEAD + (1 - SLENDER_HEAD) * smooth((u * along) / SLENDER_NECK);
  const tail = 1 - 0.15 * smooth((0.12 - (1 - u) * along) / 0.12);
  return SLENDER_WIDTH * head * tail;
}

// One body sample: where it sits along the spine (arc share) and its
// half-width (radii).
type Sample = { s: number; w: number };

// The first squirm: the rings bunch where the wave passes, everywhere,
// the head included, and a bunched part swells by a set share.
function roundSquirm(u: number, wave: number, show: number): Sample {
  const s = u + (show * SQUIRM_BUNCH * (Math.sin(2 * Math.PI * u + wave) - Math.sin(wave))) / (2 * Math.PI);
  const bunched = -Math.cos(2 * Math.PI * u + wave);
  return { s, w: larvaWidth(u) * (1 + show * SQUIRM_SWELL * bunched) };
}

// The second squirm: the same wave, but the front only stretches (the head
// reaches forward, thin) and every part keeps its volume, so it is as much
// wider as it is shorter (width ~ 1 / sqrt(stretch)).
function slenderSquirm(n: number, wave: number, along: number, show: number, widthOf: (u: number) => number): Sample[] {
  const stretch: number[] = [];
  for (let k = 0; k <= n; k += 1) {
    const u = k / n;
    const c = 1 + show * SLENDER_BUNCH * Math.cos(2 * Math.PI * u * along + wave);
    const trunk = smooth((u * along) / SLENDER_REACH);
    stretch.push(trunk * c + (1 - trunk) * Math.max(c, 1));
  }
  // Arc share from the stretches, the whole length kept.
  const at = [0];
  for (let k = 1; k <= n; k += 1) at.push(at[k - 1] + (stretch[k - 1] + stretch[k]) / 2);
  const total = at[n];
  return stretch.map((c, k) => ({ s: at[k] / total, w: widthOf(k / n) / Math.sqrt(c) }));
}

// The parasite: an even body, the head end tapering to a blunt point over
// the first 6% of the length, the tail to a short cone over the last 6%
// (`ends` times those shares).
export function parasiteWidth(u: number, ends = 1) {
  const head = 0.35 + 0.65 * smooth(u / (0.06 * ends));
  const t = Math.min(Math.max((u - (1 - 0.06 * ends)) / (0.06 * ends), 0), 1);
  const tail = 1 - 0.7 * (0.5 * smooth(t) + 0.5 * t);
  return SLENDER_WIDTH * head * tail;
}

// The snake: an oval head (`SNAKE_HEAD` of the length, `SNAKE_HEAD_WIDTH`
// of the trunk), a slight neck behind it, an even trunk and a tail that
// tapers to a point over `SNAKE_TAIL` (`ends` times those shares).
export function snakeWidth(u: number, ends = 1) {
  const headShare = SNAKE_HEAD * ends;
  const tailShare = SNAKE_TAIL * ends;
  const half = headShare / 2;
  const e = (u - half) / (half * 1.1);
  const oval = SNAKE_HEAD_WIDTH * Math.sqrt(Math.max(1 - e * e, 0));
  const neck = 0.82 + 0.18 * smooth((u - headShare) / (0.06 * ends));
  const front = u < half ? oval : Math.max(oval, neck);
  const t = Math.min(Math.max((u - (1 - tailShare)) / tailShare, 0), 1);
  const tail = 0.04 + 0.96 * (0.5 * (1 - smooth(t)) + 0.5 * (1 - t));
  return SLENDER_WIDTH * front * tail;
}

function smooth(t: number) {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
}

// Points along the spine: the nose, then the joints.
function spine(joints: Float64Array, index: number, radius: number, count: number, nose: number) {
  const base = index * count * 2;
  const hx = joints[base];
  const hy = joints[base + 1];
  let dx = hx - joints[base + 2];
  let dy = hy - joints[base + 3];
  const length = vectorLength(dx, dy) || 1;
  dx /= length;
  dy /= length;
  const points = [hx + dx * nose * radius, hy + dy * nose * radius];
  for (let k = 0; k < count; k += 1) {
    points.push(joints[base + k * 2], joints[base + k * 2 + 1]);
  }
  return points;
}

// Samples the spine at arc share `s` (0 to 1): point and unit normal.
function sampler(points: number[]) {
  const lengths = [0];
  for (let k = 2; k < points.length; k += 2) {
    lengths.push(lengths[lengths.length - 1] + vectorLength(points[k] - points[k - 2], points[k + 1] - points[k - 1]));
  }
  const total = lengths[lengths.length - 1] || 1;
  return (s: number) => {
    const target = Math.min(Math.max(s, 0), 1) * total;
    let k = 1;
    while (k < lengths.length - 1 && lengths[k] < target) k += 1;
    const span = lengths[k] - lengths[k - 1] || 1;
    const t = (target - lengths[k - 1]) / span;
    const ax = points[(k - 1) * 2];
    const ay = points[(k - 1) * 2 + 1];
    const bx = points[k * 2];
    const by = points[k * 2 + 1];
    const tx = (ax - bx) / span;
    const ty = (ay - by) / span;
    return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, nx: -ty, ny: tx };
  };
}

// One body laid out along its spine: for each sample `k` (nose 0 to tail
// `n`), its spine point, unit normal and half-width (world units). Shared
// by the canvas drawing below and the GPU mesh (`crawlerMesh.ts`).
export type LarvaLayout = {
  n: number;
  centre: number[];
  normals: number[];
  widths: number[];
  // The form's width factor for this skin (radii of the half-width per
  // `slender` half-width), as the painting uses it.
  wide: number;
};

export function larvaLayout(
  joints: Float64Array,
  index: number,
  radius: number,
  form: LarvaForm,
  skin: LarvaSkin,
  squirm: number,
  waves: boolean,
): LarvaLayout {
  const at = sampler(spine(joints, index, radius, LARVA_BODY[form].joints, NOSE[form]));
  const along = ALONG[form];
  const ends = ENDS[form];
  const n = SAMPLES_OF[form];
  const show = waves ? 1 : 0;
  const widthOf = skin === 'parasite'
    ? (u: number) => parasiteWidth(u, ends)
    : skin === 'snake'
      ? (u: number) => snakeWidth(u, ends)
      : (u: number) => slenderWidth(u, along);
  const samples = form === 'round' && skin === 'larva' ? null : slenderSquirm(n, squirm, along, show, widthOf);
  // The ringed larva keeps the widths it always had; the smooth skins
  // follow the form's width. On `thin` and `thread` the larva is as wide
  // as they are.
  const wide = skin === 'larva' ? (form === 'thin' || form === 'thread' ? 0.5 : 1) : WIDE[form];
  const centre: number[] = [];
  const normals: number[] = [];
  const widths: number[] = [];
  for (let k = 0; k <= n; k += 1) {
    // The wave runs toward the head (u falling) as time goes on.
    const { s, w: share } = samples ? samples[k] : roundSquirm(k / n, squirm, show);
    const p = at(s);
    centre.push(p.x, p.y);
    normals.push(p.nx, p.ny);
    widths.push(share * wide * radius);
  }
  return { n, centre, normals, widths, wide };
}

// A laid-out body's whole outline, every sample a corner (for the GPU
// mesh's shadow picture, painted once).
export function larvaOutline({ n, centre, normals, widths }: LarvaLayout) {
  const left: number[] = [];
  const right: number[] = [];
  for (let k = 0; k <= n; k += 1) {
    const w = widths[k];
    left.push(centre[k * 2] + normals[k * 2] * w, centre[k * 2 + 1] + normals[k * 2 + 1] * w);
    right.push(centre[k * 2] - normals[k * 2] * w, centre[k * 2 + 1] - normals[k * 2 + 1] * w);
  }
  return ribbon({ left, right, centre, widths }, 0, n, true);
}

export function drawLarva(
  ctx: CanvasRenderingContext2D,
  joints: Float64Array,
  index: number,
  radius: number,
  look: LarvaLook,
) {
  const form = look.form ?? 'slender';
  const skin = look.skin ?? 'larva';
  const along = ALONG[form];
  const ends = ENDS[form];
  const { n, centre, normals, widths, wide } = larvaLayout(joints, index, radius, form, skin, look.squirm, look.waves !== false);
  const left: number[] = [];
  const right: number[] = [];
  for (let k = 0; k <= n; k += 1) {
    const w = widths[k];
    left.push(centre[k * 2] + normals[k * 2] * w, centre[k * 2 + 1] + normals[k * 2 + 1] * w);
    right.push(centre[k * 2] - normals[k * 2] * w, centre[k * 2 + 1] - normals[k * 2 + 1] * w);
  }

  ctx.save();
  if (look.grow && look.lift > 0) {
    const mid = n >> 1;
    const cx = centre[mid * 2];
    const cy = centre[mid * 2 + 1];
    const scale = 1 + TOP_GROW * look.lift;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);
  }

  const lengthPx = (LARVA_BODY[form].joints - 1) * LARVA_BODY[form].spacing * radius * look.pixelRatio;
  const body: Body = { left, right, centre, widths, stride: outlineStride(lengthPx, n) };
  const trunk = SLENDER_WIDTH * (skin === 'larva' && form === 'round' ? LARVA_WIDTH / SLENDER_WIDTH : 1) * wide * radius;
  const outline = ribbon(body, 0, n, true);

  const [r, g, b] = look.tone;
  if (look.shadow && look.lift > 0) {
    const scale = look.pixelRatio;
    ctx.shadowColor = `rgba(0, 0, 0, ${TOP_SHADOW_ALPHA * look.lift})`;
    ctx.shadowBlur = TOP_SHADOW_BLUR * radius * scale;
    ctx.shadowOffsetX = TOP_SHADOW_OFFSET * 0.6 * radius * scale;
    ctx.shadowOffsetY = TOP_SHADOW_OFFSET * radius * scale;
  }
  const layer = look.layer ?? 'all';
  const fill = skin === 'parasite' ? `rgba(${r}, ${g}, ${b}, ${PARASITE_ALPHA})` : `rgb(${r}, ${g}, ${b})`;
  ctx.fillStyle = fill;
  if (layer !== 'marks') ctx.fill(outline);
  ctx.shadowColor = 'transparent';

  // A body lying over itself is drawn in pieces from the tail to the head,
  // each covering the ones before, so the part on top hides what lies
  // below (drawn whole, the lower part's rings and outline would show
  // through). Any other body is drawn in one piece.
  // The translucent parasite is drawn whole: a part lying over another
  // lets it show, as a body over another body does.
  const pieces = skin !== 'parasite' && crossesItself(body) ? SELF_PIECES : 1;
  for (let piece = pieces - 1; piece >= 0; piece -= 1) {
    const from = Math.round((piece / pieces) * n);
    const to = Math.round(((piece + 1) / pieces) * n);
    if (pieces > 1 && layer !== 'marks') {
      // One sample more toward the head, under the piece drawn next in the
      // same colour, so no seam shows between pieces.
      ctx.fill(ribbon(body, Math.max(from - 1, 0), to, true));
    }
    // In one piece the clip and the stroke follow the outline itself.
    const whole = pieces === 1 && crawlerDrawing !== 'legacy';
    ctx.save();
    ctx.clip(whole ? outline : ribbon(body, from, to, true));
    const strip: Strip = { ctx, centre, normals, widths, from, to, layer };
    if (skin === 'parasite') {
      paintParasite(strip, trunk, ends, r, g, b);
    } else if (skin === 'snake') {
      paintSnake(strip, trunk, look.pattern ?? 'plain', ends, r, g, b);
    } else if (skin === 'caterpillar') {
      paintCaterpillar(strip, trunk, along, ends, r, g, b);
    } else if (layer !== 'marks') {
      paintLarva(strip, { left, right, stride: body.stride }, trunk, radius * wide, form, along, pieces > 1, r, g, b);
    }
    ctx.restore();
    if (layer === 'marks') continue;

    // The outline along the sides and the true ends only; the parasite's
    // faint, as a thin wet skin.
    // The caterpillar's soft, as its fine hairs blur the edge.
    ctx.strokeStyle = skin === 'parasite'
      ? `rgba(${r * 0.62 | 0}, ${g * 0.6 | 0}, ${b * 0.55 | 0}, 0.55)`
      : skin === 'caterpillar'
        ? `rgba(${r * 0.45 | 0}, ${g * 0.5 | 0}, ${b * 0.35 | 0}, 0.45)`
        : `rgba(${r * 0.4 | 0}, ${g * 0.35 | 0}, ${b * 0.3 | 0}, 0.7)`;
    ctx.lineWidth = skin === 'larva' ? Math.max(radius * wide * 0.06, 0.6) : Math.max(trunk * 0.14, 0.5);
    ctx.stroke(whole ? outline : ribbon(body, from, to, false));
  }
  ctx.restore();
}

// `Skin` `Plain` (proposal of 2026-12-23, on the sample page
// `crawler-plain-samples.html` first): the body as a plain silhouette in the
// dot's colour, as `Circle` is for the dots. The three looks still to be
// chosen on screen are options here.
export type PlainOutline = 'capsule' | 'slender' | 'tapered';
// How `Squirm` shows without rings: the travelling swell only, the swell
// with a bunched part lighter and a stretched part darker, or not at all.
export type PlainSquirm = 'width' | 'shade' | 'off';

export type PlainLook = Pick<LarvaLook, 'squirm' | 'lift' | 'shadow' | 'grow' | 'pixelRatio'> & {
  // The body's colour (0xrrggbb), `Glow` already applied.
  colour: number;
  form: LarvaForm;
  outline: PlainOutline;
  squirmLook: PlainSquirm;
  // A faint darker edge (`縁取り` `うすく`).
  edge: boolean;
  // `Rim %`, 5 to 100: below 100 only an inside rim is drawn.
  rim: number;
};

// How much lighter a bunched part, and darker a stretched one, is drawn
// with `shade`, at the squirm's full bunching.
export const PLAIN_SHADE = 0.22;
// How far the nose lies in front of the head joint (radii), every build;
// the round cap adds the half-width beyond it.
const PLAIN_NOSE = 0.15;

function capsuleWidth() {
  return SLENDER_WIDTH;
}

// A `Plain` body laid out along its spine, as `larvaLayout` lays out the
// skins, with per sample how bunched it is: -1 fully stretched to 1 fully
// bunched (for `shade`). Shared by the canvas drawing below and the GPU
// mesh (`crawlerMesh.ts`).
export type PlainLayout = LarvaLayout & { bunch: number[] };

export function plainLayout(
  joints: Float64Array,
  index: number,
  radius: number,
  form: LarvaForm,
  squirm: number,
  squirmLook: PlainSquirm,
  outline: PlainOutline = 'capsule',
): PlainLayout {
  const along = ALONG[form];
  const n = SAMPLES_OF[form];
  const at = sampler(spine(joints, index, radius, LARVA_BODY[form].joints, PLAIN_NOSE));
  const widthOf = outline === 'tapered'
    ? (u: number) => parasiteWidth(u, ENDS[form])
    : outline === 'slender' ? (u: number) => slenderWidth(u, along) : capsuleWidth;
  const show = squirmLook === 'off' ? 0 : 1;
  const samples = slenderSquirm(n, squirm, along, show, widthOf);
  const wide = WIDE[form];
  const centre: number[] = [];
  const normals: number[] = [];
  const widths: number[] = [];
  const bunch: number[] = [];
  for (let k = 0; k <= n; k += 1) {
    const { s, w: share } = samples[k];
    const base = widthOf(k / n);
    const p = at(s);
    centre.push(p.x, p.y);
    normals.push(p.nx, p.ny);
    widths.push(share * wide * radius);
    // width ~ 1 / sqrt(stretch), so stretch = (base / share)^2.
    const stretch = base > 0 && share > 0 ? (base / share) ** 2 : 1;
    bunch.push(Math.max(-1, Math.min(1, (1 - stretch) / SLENDER_BUNCH)));
  }
  return { n, centre, normals, widths, wide, bunch };
}

// The ring's full stroke width for `Rim %` below 100 (half of it lies
// inside the outline, where the stroke is clipped), world units.
export function plainRimWidth(form: LarvaForm, radius: number, rim: number) {
  return 2 * SLENDER_WIDTH * WIDE[form] * radius * (rim / 100);
}

export function drawPlainCrawler(
  ctx: CanvasRenderingContext2D,
  joints: Float64Array,
  index: number,
  radius: number,
  look: PlainLook,
) {
  const { form } = look;
  const { n, centre, normals, widths, bunch } = plainLayout(joints, index, radius, form, look.squirm, look.squirmLook, look.outline);
  const wide = WIDE[form];
  const left: number[] = [];
  const right: number[] = [];
  for (let k = 0; k <= n; k += 1) {
    const w = widths[k];
    left.push(centre[k * 2] + normals[k * 2] * w, centre[k * 2 + 1] + normals[k * 2 + 1] * w);
    right.push(centre[k * 2] - normals[k * 2] * w, centre[k * 2 + 1] - normals[k * 2 + 1] * w);
  }

  ctx.save();
  if (look.grow && look.lift > 0) {
    const mid = n >> 1;
    const cx = centre[mid * 2];
    const cy = centre[mid * 2 + 1];
    const scale = 1 + TOP_GROW * look.lift;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.translate(-cx, -cy);
  }
  const r = (look.colour >> 16) & 255;
  const g = (look.colour >> 8) & 255;
  const b = look.colour & 255;
  const lengthPx = (LARVA_BODY[form].joints - 1) * LARVA_BODY[form].spacing * radius * look.pixelRatio;
  const body: Body = { left, right, centre, widths, stride: outlineStride(lengthPx, n) };
  const trunk = SLENDER_WIDTH * wide * radius;
  const filled = look.rim >= 100;
  const rimWidth = plainRimWidth(form, radius, look.rim);
  const fill = `rgb(${r}, ${g}, ${b})`;

  // The whole outline, built once when it is needed more than once.
  const shared = crawlerDrawing !== 'legacy';
  let wholeOutline: Path2D | null = null;
  const outlineOf = () => (wholeOutline ??= ribbon(body, 0, n, true));
  // The shadow of the one on top, cast by the whole outline once.
  if (look.shadow && look.lift > 0) {
    const scale = look.pixelRatio;
    ctx.save();
    ctx.shadowColor = `rgba(0, 0, 0, ${TOP_SHADOW_ALPHA * look.lift})`;
    ctx.shadowBlur = TOP_SHADOW_BLUR * radius * scale;
    ctx.shadowOffsetX = TOP_SHADOW_OFFSET * 0.6 * radius * scale;
    ctx.shadowOffsetY = TOP_SHADOW_OFFSET * radius * scale;
    const outline = shared ? outlineOf() : ribbon(body, 0, n, true);
    if (filled) {
      ctx.fillStyle = fill;
      ctx.fill(outline);
    } else {
      ctx.clip(outline);
      ctx.strokeStyle = fill;
      ctx.lineWidth = rimWidth;
      ctx.lineJoin = 'round';
      ctx.stroke(outline);
    }
    ctx.restore();
  }

  // A body lying over itself is drawn in pieces from the tail to the head,
  // so the part on top covers the one below and no hole shows where the
  // outline crosses itself.
  const pieces = crossesItself(body) ? SELF_PIECES : 1;
  for (let piece = pieces - 1; piece >= 0; piece -= 1) {
    const from = Math.round((piece / pieces) * n);
    const to = Math.round(((piece + 1) / pieces) * n);
    const whole = pieces === 1 && shared;
    const part = whole ? outlineOf() : ribbon(body, Math.max(from - (pieces > 1 ? 1 : 0), 0), to, true);
    ctx.save();
    ctx.clip(part);
    if (filled && look.squirmLook === 'shade') {
      // The bands are the fill: each pixel is painted about once.
      shadeBands(ctx, body, bunch, from, to, r, g, b);
    } else if (filled) {
      ctx.fillStyle = fill;
      ctx.fill(part);
    } else {
      // The ground first, so a lower body does not show inside the rim.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#000';
      ctx.fill(part);
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = fill;
      ctx.lineWidth = rimWidth;
      ctx.lineJoin = 'round';
      ctx.stroke(whole ? part : ribbon(body, from, to, false));
    }
    ctx.restore();
    if (look.edge) {
      ctx.strokeStyle = `rgba(${r * 0.45 | 0}, ${g * 0.45 | 0}, ${b * 0.45 | 0}, 0.6)`;
      ctx.lineWidth = Math.max(trunk * 0.14, 0.5);
      ctx.stroke(whole ? part : ribbon(body, from, to, false));
    }
  }
  ctx.restore();
}

// Samples per shade band, and between the colour stops of its gradient.
// Each band is filled once, with a gradient along its chord whose stops sit
// where each stop's sample projects onto the chord, so the shade runs
// smoothly along a bent band at 4 fills a body; a fill costs about as
// much as a band of 10 samples did (measured 2026-12-23).
export const PLAIN_SHADE_BAND = 30;
export const PLAIN_SHADE_STOP = 5;

// The body's colour with the shade `m` (-1 stretched to 1 bunched): mixed
// toward white or black by up to `PLAIN_SHADE`.
function shaded(r: number, g: number, b: number, m: number) {
  const t = PLAIN_SHADE * Math.abs(m);
  const to = m > 0 ? 255 : 0;
  return `rgb(${(r + (to - r) * t) | 0}, ${(g + (to - g) * t) | 0}, ${(b + (to - b) * t) | 0})`;
}

// The same as one 0xrrggbb number (for the GPU mesh's vertex colours).
export function plainShaded(colour: number, m: number) {
  const t = PLAIN_SHADE * Math.abs(m);
  const to = m > 0 ? 255 : 0;
  const r = (colour >> 16) & 255;
  const g = (colour >> 8) & 255;
  const b = colour & 255;
  return (((r + (to - r) * t) | 0) << 16) | (((g + (to - g) * t) | 0) << 8) | ((b + (to - b) * t) | 0);
}

// The `shade` look as the body's fill: lighter where the body bunches,
// darker where it stretches, between samples `from` and `to`. Each band
// reaches one sample into the next, so no seam shows between them; the
// first and last take the round ends.
function shadeBands(
  ctx: CanvasRenderingContext2D,
  body: Body,
  bunch: number[],
  from: number,
  to: number,
  r: number,
  g: number,
  b: number,
) {
  const { centre } = body;
  for (let start = from; start < to; start += PLAIN_SHADE_BAND) {
    const end = Math.min(start + PLAIN_SHADE_BAND, to);
    const x0 = centre[start * 2];
    const y0 = centre[start * 2 + 1];
    const dx = centre[end * 2] - x0;
    const dy = centre[end * 2 + 1] - y0;
    const span = dx * dx + dy * dy || 1;
    const gradient = ctx.createLinearGradient(x0, y0, x0 + dx, y0 + dy);
    let last = 0;
    for (let k = start; k <= end; k += PLAIN_SHADE_STOP) {
      const at = ((centre[k * 2] - x0) * dx + (centre[k * 2 + 1] - y0) * dy) / span;
      last = Math.min(Math.max(at, last), 1);
      gradient.addColorStop(last, shaded(r, g, b, bunch[k]));
    }
    gradient.addColorStop(1, shaded(r, g, b, bunch[end]));
    ctx.fillStyle = gradient;
    ctx.fill(ribbon(body, start, Math.min(end + 1, to), true));
  }
}

// Pieces a body lying over itself is drawn in: each short enough not to
// cover itself.
export const SELF_PIECES = 4;

// `stride`: the outline takes every `stride`-th sample (and always both
// ends of a run), so on a small screen a path has no more corners than
// show. The samples themselves, and every mark placed on them, stay.
type Body = { left: number[]; right: number[]; centre: number[]; widths: number[]; stride?: number };

// About how far apart, in device pixels, the outline's corners lie at most
// when the samples lie closer than that (`?crawldraw=legacy`: every sample).
export const OUTLINE_STEP_PX = 2.5;
// The most samples one corner of the outline stands for.
const MAX_STRIDE = 4;

// The stride for a body `lengthPx` device pixels long drawn with `n` samples.
export function outlineStride(lengthPx: number, n: number) {
  if (crawlerDrawing === 'legacy' || !(lengthPx > 0)) return 1;
  return Math.max(1, Math.min(MAX_STRIDE, Math.floor(OUTLINE_STEP_PX / (lengthPx / n))));
}

// The outline of samples `from` to `to`: down the left side, round the tail
// if it is there, up the right side, round the nose if it is there. Closed
// for filling; open, the cut ends are left out, for stroking.
function ribbon({ left, right, centre, widths, stride = 1 }: Body, from: number, to: number, closed: boolean) {
  const n = widths.length - 1;
  const path = new Path2D();
  path.moveTo(left[from * 2], left[from * 2 + 1]);
  for (let k = from + stride; k < to; k += stride) path.lineTo(left[k * 2], left[k * 2 + 1]);
  if (to > from) path.lineTo(left[to * 2], left[to * 2 + 1]);
  if (to === n) {
    cap(path, centre, left, widths, n, n - 1);
  } else if (!closed) {
    path.moveTo(right[to * 2], right[to * 2 + 1]);
  }
  path.lineTo(right[to * 2], right[to * 2 + 1]);
  for (let k = to - stride; k > from; k -= stride) path.lineTo(right[k * 2], right[k * 2 + 1]);
  if (to > from) path.lineTo(right[from * 2], right[from * 2 + 1]);
  if (from === 0) {
    cap(path, centre, right, widths, 0, 1);
  }
  if (closed) path.closePath();
  return path;
}

// Whether two parts of the body at least a fifth of its length apart
// overlap (also the GPU mesh's, for the rings' cut-out).
export function crossesItself({ centre, widths }: Pick<Body, 'centre' | 'widths'>) {
  const n = widths.length - 1;
  const apart = n / 5;
  for (let a = 0; a <= n; a += 2) {
    for (let b = a + apart; b <= n; b += 2) {
      const dx = centre[a * 2] - centre[b * 2];
      const dy = centre[a * 2 + 1] - centre[b * 2 + 1];
      const reach = 0.9 * (widths[a] + widths[b]);
      if (dx * dx + dy * dy < reach * reach) return true;
    }
  }
  return false;
}

// The first form's head: a darker, rounded capsule at the front.
function roundHead(ctx: CanvasRenderingContext2D, centre: number[], radius: number, r: number, g: number, b: number) {
  const head = Math.round((centre.length / 2 - 1) * 0.1);
  ctx.fillStyle = `rgba(${r * 0.6 | 0}, ${g * 0.5 | 0}, ${b * 0.4 | 0}, 0.75)`;
  ctx.beginPath();
  ctx.ellipse(
    (centre[0] + centre[head * 2]) / 2,
    (centre[1] + centre[head * 2 + 1]) / 2,
    radius * 0.42,
    radius * 0.52,
    Math.atan2(centre[1] - centre[head * 2 + 1], centre[0] - centre[head * 2]),
    0,
    Math.PI * 2,
  );
  ctx.fill();
}

// The second form's head: the dark mouthparts seen through the pale skin,
// drawn as a dark half circle over the round front.
function darkHead(ctx: CanvasRenderingContext2D, centre: number[], widths: number[], r: number, g: number, b: number) {
  const cx = centre[0];
  const cy = centre[1];
  const facing = Math.atan2(cy - centre[3], cx - centre[2]);
  // A dark brown, just lifted off a black ground.
  ctx.fillStyle = `rgb(${r * 0.36 | 0}, ${g * 0.24 | 0}, ${b * 0.16 | 0})`;
  ctx.beginPath();
  ctx.arc(cx, cy, widths[0] * 1.05, facing - Math.PI / 2, facing + Math.PI / 2);
  ctx.closePath();
  ctx.fill();
}

// A half circle at one end (`end`, with `inner` the sample next to it),
// from the side point already reached to the opposite side, bulging away
// from the body.
function cap(path: Path2D, centre: number[], side: number[], widths: number[], end: number, inner: number) {
  const cx = centre[end * 2];
  const cy = centre[end * 2 + 1];
  const from = Math.atan2(side[end * 2 + 1] - cy, side[end * 2] - cx);
  const ox = cx - centre[inner * 2];
  const oy = cy - centre[inner * 2 + 1];
  // Canvas angles grow clockwise on screen: the clockwise half passes
  // through from + pi / 2.
  const outward = Math.cos(from + Math.PI / 2) * ox + Math.sin(from + Math.PI / 2) * oy > 0;
  path.arc(cx, cy, widths[end], from, from + Math.PI, !outward);
}

function strokeAlong(ctx: CanvasRenderingContext2D, points: number[], from: number, to: number, width: number, colour: string, stride = 1) {
  ctx.beginPath();
  ctx.moveTo(points[from * 2], points[from * 2 + 1]);
  for (let k = from + stride; k < to; k += stride) ctx.lineTo(points[k * 2], points[k * 2 + 1]);
  if (to > from) ctx.lineTo(points[to * 2], points[to * 2 + 1]);
  ctx.lineWidth = width;
  ctx.strokeStyle = colour;
  ctx.stroke();
}

// A run of samples `from` to `to` of one body, for painting along it.
type Strip = {
  ctx: CanvasRenderingContext2D;
  centre: number[];
  normals: number[];
  widths: number[];
  from: number;
  to: number;
  // Which marks to paint (`LarvaLook.layer`).
  layer: PaintLayer;
};

// Whether a strip paints the marks that are a share of the body's colour,
// and those in a fixed colour.
const bodyMarks = (strip: Strip) => strip.layer !== 'marks';
const fixedMarks = (strip: Strip) => strip.layer !== 'body';

// A line along the body at `off` of the half-width from the middle (+ to
// the left), between arc shares `u0` and `u1`, with its strength faded by
// `fade(u)` (0 to 1), drawn in short runs.
function lineAlong(
  { ctx, centre, normals, widths, from, to }: Strip,
  off: number,
  u0: number,
  u1: number,
  width: number,
  colour: (alpha: number) => string,
  alpha: number,
  fade: (u: number) => number = () => 1,
) {
  const n = widths.length - 1;
  const a = Math.max(from, Math.round(u0 * n));
  const b = Math.min(to, Math.round(u1 * n));
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  // Runs of `RUN` samples; neighbouring runs whose strength rounds to the
  // same step are drawn as one stroke, so an unfaded line costs one stroke.
  const RUN = 6;
  const STEP = 0.03;
  let open = -1;
  let level = 0;
  const flush = (end: number) => {
    if (open < 0) return;
    ctx.beginPath();
    for (let k = open; k <= end; k += 1) {
      const x = centre[k * 2] + normals[k * 2] * widths[k] * off;
      const y = centre[k * 2 + 1] + normals[k * 2 + 1] * widths[k] * off;
      if (k === open) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = colour(level * STEP);
    ctx.stroke();
    open = -1;
  };
  for (let start = a; start < b; start += RUN) {
    const end = Math.min(start + RUN, b);
    const step = Math.round((alpha * fade((start + end) / 2 / n)) / STEP);
    if (open >= 0 && step !== level) flush(start);
    if (step <= 0) continue;
    if (open < 0) {
      open = start;
      level = step;
    }
    if (end === b) flush(end);
  }
  flush(b);
}

// The parasite: the gut showing through as a faint darker line down the
// middle, fading toward both ends, a lighter oblong behind the head (the
// ventriculus) and a thin wet line along one side. `e`: the form's `ENDS`.
function paintParasite(strip: Strip, trunk: number, e: number, r: number, g: number, b: number) {
  const head = (x: number) => x * e;
  const tail = (x: number) => 1 - (1 - x) * e;
  const ends = (u: number) => smooth((u - head(0.06)) / head(0.12)) * smooth((tail(0.95) - u) / head(0.15));
  if (bodyMarks(strip)) lineAlong(strip, 0, head(0.06), tail(0.95), trunk * 0.6, (a) => `rgba(${r * 0.66 | 0}, ${g * 0.62 | 0}, ${b * 0.55 | 0}, ${a})`, 0.45, ends);
  if (!fixedMarks(strip)) return;
  lineAlong(strip, 0, head(0.1), head(0.17), trunk * 0.95, (a) => `rgba(255, 252, 242, ${a})`, 0.24);
  lineAlong(strip, 0.5, head(0.05), tail(0.96), Math.max(trunk * 0.22, 0.5), (a) => `rgba(255, 255, 255, ${a})`, 0.4, ends);
}

// The snake: its pattern, a faint sheen down the back, and two eyes.
// `e`: the form's `ENDS`.
function paintSnake(strip: Strip, trunk: number, pattern: SnakePattern, e: number, r: number, g: number, b: number) {
  const dark = (share: number) => (a: number) => `rgba(${r * share | 0}, ${g * share | 0}, ${b * share | 0}, ${a})`;
  const head = SNAKE_HEAD * e;
  const toTip = (u: number) => smooth((1 - 0.005 * e - u) / (0.1 * e));
  // The pattern is a share of the body's colour (not in the `marks` layer).
  const patterned = bodyMarks(strip);
  if (patterned && pattern === 'plain') {
    // Olive above, lighter at the sides; four stripes just hinted.
    lineAlong(strip, 0, 0.02 * e, 1, trunk * 1.1, dark(0.75), 0.35, toTip);
    for (const off of [-0.85, 0.85]) lineAlong(strip, off, 0.05 * e, 1, trunk * 0.35, (a) => `rgba(${Math.min(r * 1.35, 255) | 0}, ${Math.min(g * 1.3, 255) | 0}, ${Math.min(b * 1.25, 255) | 0}, ${a})`, 0.35, toTip);
    for (const off of [-0.62, -0.25, 0.25, 0.62]) lineAlong(strip, off, head, 1, trunk * 0.16, dark(0.5), 0.18, toTip);
  } else if (patterned && pattern === 'stripes') {
    // The stripes start behind the head, as they do on the real snake.
    const neck = (u: number) => smooth((u - head) / (0.05 * e)) * toTip(u);
    // Three lines (user, 2026-12-20: four blur into one on a thin body).
    for (const off of [-0.56, 0, 0.56]) lineAlong(strip, off, head, 1, trunk * 0.26, dark(0.25), 0.7, neck);
  } else if (patterned) {
    paintCoins(strip, e, r, g, b);
  }
  if (!fixedMarks(strip)) return;
  // The sheen: a faint, broad light down one side of the back.
  lineAlong(strip, 0.32, 0.01 * e, 1, trunk * 0.32, (a) => `rgba(255, 252, 235, ${a})`, 0.14, toTip);
  if (strip.from === 0) {
    // The eyes, at the sides of the head where it is widest.
    const k = Math.round((head / 2) * (strip.widths.length - 1));
    const { ctx, centre, normals, widths } = strip;
    ctx.fillStyle = 'rgb(18, 14, 10)';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(
        centre[k * 2] + normals[k * 2] * widths[k] * 0.68 * side,
        centre[k * 2 + 1] + normals[k * 2 + 1] * widths[k] * 0.68 * side,
        Math.max(widths[k] * 0.2, 0.6),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
}

// The green caterpillar: matte, a broad faint light down the back,
// faint creases between segments, a thin yellow line down the middle, a
// short yellow dash at each side of every segment, and a round head a
// shade darker than the body.
// `e`: the form's `ENDS`.
function paintCaterpillar(strip: Strip, trunk: number, along: number, e: number, r: number, g: number, b: number) {
  const { ctx, centre, normals, widths, from, to } = strip;
  const count = widths.length - 1;
  const tail = (x: number) => 1 - (1 - x) * e;
  const ends = (u: number) => smooth((u - 0.06 * e) / (0.06 * e)) * smooth((tail(0.97) - u) / (0.06 * e));
  if (fixedMarks(strip)) lineAlong(strip, 0, 0.04 * e, tail(0.98), trunk * 1.1, (a) => `rgba(220, 240, 170, ${a})`, 0.12, ends);
  const segments = CATERPILLAR_SEGMENTS * along;
  const head = 0.06 / along;
  const at = (k: number, off: number) => [
    centre[k * 2] + normals[k * 2] * widths[k] * off,
    centre[k * 2 + 1] + normals[k * 2 + 1] * widths[k] * off,
  ];
  // The creases, in one stroke.
  if (bodyMarks(strip)) {
    ctx.beginPath();
    for (let n = 1; n < segments; n += 1) {
      const k = Math.round((head + (n / segments) * (1 - head)) * count);
      if (k < from || k > to) continue;
      const [ax, ay] = at(k, 0.9);
      const [bx, by] = at(k, -0.9);
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
  }
  ctx.lineWidth = Math.max(trunk * 0.08, 0.5);
  ctx.strokeStyle = `rgba(${r * 0.55 | 0}, ${g * 0.62 | 0}, ${b * 0.4 | 0}, 0.22)`;
  ctx.stroke();
  }
  if (fixedMarks(strip)) {
    lineAlong(strip, 0, 0.08 * e, tail(0.96), Math.max(trunk * 0.14, 0.5), (a) => `rgba(236, 220, 96, ${a})`, 0.45, ends);
    // The side dashes, in one stroke: one in the middle of each segment.
    ctx.beginPath();
    for (let n = 0; n < segments - 1; n += 1) {
      const mid = head + ((n + 0.5) / segments) * (1 - head);
      const half = ((CATERPILLAR_DASH / 2) / segments) * (1 - head);
      const k0 = Math.max(from, Math.round((mid - half) * count));
      const k1 = Math.min(to, Math.round((mid + half) * count));
      if (k1 <= k0) continue;
      for (const side of [-1, 1]) {
        for (let k = k0; k <= k1; k += 1) {
          const [x, y] = at(k, CATERPILLAR_DASH_OFF * side);
          if (k === k0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
  }
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(trunk * 0.16, 0.5);
  ctx.strokeStyle = 'rgba(240, 222, 100, 0.42)';
  ctx.stroke();
  }
  if (from === 0 && bodyMarks(strip)) {
    const k = Math.round(head * count);
    const facing = Math.atan2(centre[1] - centre[k * 2 + 1], centre[0] - centre[k * 2]);
    ctx.fillStyle = `rgba(${r * 0.82 | 0}, ${g * 0.86 | 0}, ${b * 0.7 | 0}, 0.8)`;
    ctx.beginPath();
    ctx.ellipse((centre[0] + centre[k * 2]) / 2, (centre[1] + centre[k * 2 + 1]) / 2, widths[k] * 0.62, widths[k] * 0.8, facing, 0, Math.PI * 2);
    ctx.fill();
  }
}

// The mamushi's marks: paired dark coins with lighter centres along the
// back, the two sides a little out of step, smaller toward the tail.
// A sample covers the same length on `thin` and `thread`, so the gap in
// samples keeps the coins' spacing and a longer body holds more of them.
function paintCoins({ ctx, centre, normals, widths, from, to }: Strip, e: number, r: number, g: number, b: number) {
  const n = widths.length - 1;
  // Arc between coins on one side, in samples (about 5 half-widths).
  const gap = 8;
  const first = Math.round((SNAKE_HEAD + 0.03) * e * n);
  const last = Math.round((1 - 0.05 * e) * n);
  for (const [side, shift] of [[1, 0], [-1, Math.round(gap / 2)]] as const) {
    for (let k = first + shift; k <= last; k += gap) {
      if (k < from || k > to) continue;
      const w = widths[k];
      const x = centre[k * 2] + normals[k * 2] * w * 0.4 * side;
      const y = centre[k * 2 + 1] + normals[k * 2 + 1] * w * 0.4 * side;
      const size = Math.max(w * 0.6, 0.5);
      ctx.fillStyle = `rgba(${r * 0.3 | 0}, ${g * 0.26 | 0}, ${b * 0.22 | 0}, 0.85)`;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(${r * 0.85 | 0}, ${g * 0.8 | 0}, ${b * 0.75 | 0}, 0.9)`;
      ctx.beginPath();
      ctx.arc(x, y, size * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

// The ringed larva: a light band down the back, rings across it, and the
// head. `scale`: the radius times the form's width.
function paintLarva(
  { ctx, centre, widths, from, to }: Strip,
  { left, right, stride }: { left: number[]; right: number[]; stride?: number },
  trunk: number,
  scale: number,
  form: LarvaForm,
  along: number,
  inPieces: boolean,
  r: number,
  g: number,
  b: number,
) {
  const count = widths.length - 1;
  // Rounded back: a light band down the middle, darker flanks.
  ctx.lineCap = inPieces ? 'butt' : 'round';
  ctx.lineJoin = 'round';
  strokeAlong(ctx, centre, Math.max(from, 2), Math.min(to, count - 1), 1.4 * trunk, `rgba(255, 252, 240, 0.28)`, stride);
  // Rings: short creases across the back.
  ctx.strokeStyle = `rgba(${r * 0.55 | 0}, ${g * 0.5 | 0}, ${b * 0.45 | 0}, 0.4)`;
  ctx.lineWidth = Math.max(scale * 0.07, 0.6);
  const rings = LARVA_RINGS * along;
  // One stroke for all the rings (`?crawldraw=legacy`: one each); they do
  // not cross, so they look the same.
  const oneStroke = crawlerDrawing !== 'legacy';
  if (oneStroke) ctx.beginPath();
  for (let ring = 1; ring <= rings; ring += 1) {
    const k = Math.round(2 + (ring / (rings + 1)) * (count - 3));
    if (k < from || k >= to) continue;
    if (!oneStroke) ctx.beginPath();
    ctx.moveTo(left[k * 2], left[k * 2 + 1]);
    ctx.quadraticCurveTo(
      centre[(k - 1) * 2] * 2 - (left[k * 2] + right[k * 2]) / 2,
      centre[(k - 1) * 2 + 1] * 2 - (left[k * 2 + 1] + right[k * 2 + 1]) / 2,
      right[k * 2],
      right[k * 2 + 1],
    );
    if (!oneStroke) ctx.stroke();
  }
  if (oneStroke) ctx.stroke();
  if (from === 0) {
    if (form !== 'round') {
      darkHead(ctx, centre, widths, r, g, b);
    } else {
      roundHead(ctx, centre, scale, r, g, b);
    }
  }
}
