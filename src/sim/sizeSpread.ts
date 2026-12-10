// `Size spread` (Particles card, spec `Size spread, each dot its own size`):
// each dot its own size around `Size`, like stones of one kind on a table,
// all cut from the same rock. Pure code.
//
// Each dot ID has a fixed draw `u` between -1 and 1, even on a log scale.
// Its radius is `Size × 2^(spread × u)`: spread 0 gives every dot `Size`;
// spread 1 gives half to double `Size`, and `Size` is the middle dot. One
// density: a dot's mass goes with its area, `Weight × (r / Size)²`.

import { SETTING_RANGES } from './settings';

// Named knob: the factor the slider's end reaches each way from `Size`
// (`2`: half to double, user 2026-12-11).
export const SIZE_SPREAD_END_FACTOR = 2;

// A new draw: a whole number, kept small so it reads well in the overlay.
export function newSizeSeed() {
  return 1 + Math.floor(Math.random() * 999999);
}

// Dot `id`'s draw, between -1 and 1. A hash of the seed and the ID, so a
// change of `Count` keeps the draws of the dots that stay.
export function sizeDraw(seed: number, id: number) {
  let h = Math.imul(id + 1, 0x9e3779b1) ^ mix32(seed ^ 0x51ed270b);
  h = mix32(h);
  return (h / 0x100000000) * 2 - 1;
}

// A dot's radius for its draw, inside the range `Size` itself keeps.
export function spreadRadius(size: number, spread: number, draw: number) {
  if (!(spread > 0)) {
    return size;
  }
  const [min, max] = SETTING_RANGES.particleRadius;
  const radius = size * SIZE_SPREAD_END_FACTOR ** (spread * draw);
  return radius < min ? min : radius > max ? max : radius;
}

// The radii of `count` dots, by ID.
export function spreadRadii(count: number, size: number, spread: number, seed: number) {
  const radii = new Float64Array(Math.max(count, 0));
  for (let id = 0; id < radii.length; id += 1) {
    radii[id] = spreadRadius(size, spread, sizeDraw(seed, id));
  }
  return radii;
}

// How a dot's mass compares with a `Size` dot's: one density, so its area
// over the area of a `Size` dot.
export function massScale(radius: number, size: number) {
  const ratio = size > 0 ? radius / size : 1;
  return ratio * ratio;
}

// The mean dot area over the area of a `Size` dot, for an even draw on a
// log scale (no clamping): about 1.35 at spread 1.
export function meanAreaFactor(spread: number) {
  const k = 2 * spread * Math.log(SIZE_SPREAD_END_FACTOR);
  if (!(k > 1e-9)) {
    return 1;
  }
  return Math.sinh(k) / k;
}

// The value text: the largest dot as a factor of `Size`, `×1.00` (every
// dot `Size`) to `×2.00` (half to double). Only the largest factor, so it
// fits the value column on a phone (user, 2026-12-11; the range
// `×0.50–2.00` ran past it).
export function formatSizeSpread(spread: number) {
  const high = spread > 0 ? SIZE_SPREAD_END_FACTOR ** spread : 1;
  return `×${high.toFixed(2)}`;
}

function mix32(value: number) {
  let h = value | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}
