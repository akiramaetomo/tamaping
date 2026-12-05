// Spin blur: copies of a disc picture blurred along its own turn, so a fast
// spinning Ball shows its colours blended into rings, as a spinning top does
// to the eye. Pure pixels, no DOM. Works on any disc picture (a marble, an
// imported design).
//
// Each copy is the picture averaged over a turn of `arc` radians: the
// picture is resampled on a polar grid (angle x radius), each radius row is
// box-blurred round the circle with a running sum (so any width costs the
// same), and the result is resampled back to a square. Made once with the
// skin; per frame the renderer only picks the copy whose arc is closest to
// the turn of one physics step.
// Technique: docs/tech/marble-textures.md, `Spin Blur`.

import { type SkinPixels, clamp01 } from './skinPaint';

// Arcs (radians) of the blurred copies, roughly 1.4 times apart. `Spin
// drive` turns the Ball at up to 40 rad/s, 0.67 rad in one 1/60 s step,
// 1.33 rad with the shutter below; a hard flick can go past that.
export const SPIN_BLUR_ARCS: readonly number[] = [
  0.02, 0.03, 0.045, 0.065, 0.09, 0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1.0, 1.4, 2.0,
];
// Blurred copies are smaller: they have no fine detail left to keep.
export const SPIN_BLUR_SIZE = 256;
// How many physics steps the "shutter" stays open: 1 blurs over the turn
// between two pictures; 2 blends the colours more, as the eye does with a
// spinning top (second prototype).
export const SPIN_BLUR_SHUTTER = 2;

const ANGLES = 1024;

export function spinBlurLevels(
  source: SkinPixels,
  arcs: readonly number[] = SPIN_BLUR_ARCS,
  outSize = SPIN_BLUR_SIZE,
): SkinPixels[] {
  const radii = outSize / 2;
  const grid = polarGrid(source, radii);
  return arcs.map((arc) => toSquare(blurRows(grid, radii, arc), radii, outSize));
}

// Which copy to show for a turn of `arc` radians per step: -1 for the sharp
// picture (below the first copy), else the nearest copy on a log scale.
export function spinBlurIndex(arc: number, arcs: readonly number[] = SPIN_BLUR_ARCS) {
  const turn = Math.abs(arc);
  if (!(turn >= arcs[0] / Math.SQRT2)) {
    return -1;
  }
  let best = 0;
  for (let index = 1; index < arcs.length; index += 1) {
    if (Math.abs(Math.log(turn / arcs[index])) < Math.abs(Math.log(turn / arcs[best]))) {
      best = index;
    }
  }
  return best;
}

// Premultiplied RGBA at `ANGLES` angles x `radii` radii (the centre of each
// radial cell), sampled bilinearly from the source.
function polarGrid(source: SkinPixels, radii: number) {
  const grid = new Float32Array(ANGLES * radii * 4);
  const centre = source.size / 2;
  const sample = [0, 0, 0, 0];
  for (let k = 0; k < radii; k += 1) {
    const r = ((k + 0.5) / radii) * source.discRadius;
    for (let j = 0; j < ANGLES; j += 1) {
      const angle = (j / ANGLES) * 2 * Math.PI;
      bilinear(source, centre + Math.cos(angle) * r - 0.5, centre + Math.sin(angle) * r - 0.5, sample);
      grid.set(sample, (k * ANGLES + j) * 4);
    }
  }
  return grid;
}

// Each radius row averaged over `arc` radians round the circle.
function blurRows(grid: Float32Array, radii: number, arc: number) {
  const out = new Float32Array(grid.length);
  const width = Math.min((arc / (2 * Math.PI)) * ANGLES, ANGLES);
  const half = width / 2;
  const sums = new Float64Array((ANGLES + 1) * 4);
  for (let k = 0; k < radii; k += 1) {
    const row = k * ANGLES * 4;
    for (let j = 0; j < ANGLES; j += 1) {
      for (let c = 0; c < 4; c += 1) {
        sums[(j + 1) * 4 + c] = sums[j * 4 + c] + grid[row + j * 4 + c];
      }
    }
    for (let j = 0; j < ANGLES; j += 1) {
      // Cell j covers [j, j + 1); the window is centred on its middle.
      const from = j + 0.5 - half;
      const to = j + 0.5 + half;
      for (let c = 0; c < 4; c += 1) {
        out[row + j * 4 + c] = width > 1e-6
          ? (cumulative(sums, to, c) - cumulative(sums, from, c)) / width
          : grid[row + j * 4 + c];
      }
    }
  }
  return out;
}

// The running sum up to a fractional cell position, repeating round the
// circle.
function cumulative(sums: Float64Array, at: number, channel: number) {
  const laps = Math.floor(at / ANGLES);
  const local = at - laps * ANGLES;
  const cell = Math.floor(local);
  const part = local - cell;
  const below = sums[cell * 4 + channel];
  const next = cell < ANGLES ? sums[(cell + 1) * 4 + channel] : below;
  return laps * sums[ANGLES * 4 + channel] + below + (next - below) * part;
}

function toSquare(grid: Float32Array, radii: number, size: number): SkinPixels {
  const rgba = new Uint8ClampedArray(size * size * 4);
  const discRadius = size / 2 - 1;
  const centre = size / 2;
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const x = (column + 0.5 - centre) / discRadius;
      const y = (row + 0.5 - centre) / discRadius;
      const r = Math.hypot(x, y);
      const cover = clamp01((1 - r) * discRadius + 0.5);
      if (cover <= 0) {
        continue;
      }
      // Polar cell coordinates: radius from the centre of the first cell,
      // angle in cells.
      const radial = Math.min(Math.max(Math.min(r, 1) * radii - 0.5, 0), radii - 1);
      let around = (Math.atan2(y, x) / (2 * Math.PI)) * ANGLES - 0.5;
      around = ((around % ANGLES) + ANGLES) % ANGLES;
      const k0 = Math.floor(radial);
      const k1 = Math.min(k0 + 1, radii - 1);
      const fk = radial - k0;
      const j0 = Math.floor(around);
      const j1 = (j0 + 1) % ANGLES;
      const fj = around - j0;
      const index = (row * size + column) * 4;
      const alpha = lerp2(grid, k0, k1, j0, j1, fk, fj, 3);
      if (alpha <= 1e-6) {
        continue;
      }
      for (let c = 0; c < 3; c += 1) {
        rgba[index + c] = (lerp2(grid, k0, k1, j0, j1, fk, fj, c) * 255) / alpha;
      }
      rgba[index + 3] = Math.round(clamp01(alpha / 255) * cover * 255);
    }
  }
  return { size, discRadius, rgba };
}

function lerp2(grid: Float32Array, k0: number, k1: number, j0: number, j1: number, fk: number, fj: number, c: number) {
  const a = grid[(k0 * ANGLES + j0) * 4 + c];
  const b = grid[(k0 * ANGLES + j1) * 4 + c];
  const d = grid[(k1 * ANGLES + j0) * 4 + c];
  const e = grid[(k1 * ANGLES + j1) * 4 + c];
  return (a + (b - a) * fj) * (1 - fk) + (d + (e - d) * fj) * fk;
}

// Premultiplied colour (0 to 255 per channel, alpha 0 to 255) at a texel
// position, outside the picture transparent.
function bilinear(source: SkinPixels, px: number, py: number, out: number[]) {
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const fx = px - x0;
  const fy = py - y0;
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;
  for (let dy = 0; dy < 2; dy += 1) {
    for (let dx = 0; dx < 2; dx += 1) {
      const x = x0 + dx;
      const y = y0 + dy;
      if (x < 0 || y < 0 || x >= source.size || y >= source.size) {
        continue;
      }
      const weight = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy);
      const index = (y * source.size + x) * 4;
      const alpha = source.rgba[index + 3];
      out[0] += source.rgba[index] * (alpha / 255) * weight;
      out[1] += source.rgba[index + 1] * (alpha / 255) * weight;
      out[2] += source.rgba[index + 2] * (alpha / 255) * weight;
      out[3] += alpha * weight;
    }
  }
}
