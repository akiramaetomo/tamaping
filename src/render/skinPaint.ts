// Small pure helpers for the Ball's skin pictures (`marble.ts`,
// `strobeDisc.ts`, `spinBlur.ts`): colours, blending, noise and a loop over
// the texels of a disc picture. No DOM, no Pixi.

export type Rgb = readonly [number, number, number];
export type Px = { r: number; g: number; b: number; a: number };

// A square RGBA picture (rows top to bottom, not premultiplied) of a disc
// centred in it, `discRadius` texels in radius.
export type SkinPixels = {
  size: number;
  discRadius: number;
  rgba: Uint8ClampedArray;
};

// Paints a square picture `size` texels wide. `around` is the picture's
// half-width in disc radii (1: the disc fills it; more: room round it, as
// for a shadow on the table). `paint` gets the texel's position in disc
// radii (y down) and sets `out` (cleared to transparent first). With
// `clipToDisc` the disc's soft edge (about one texel) cuts the picture.
export function paintPicture(
  size: number,
  around: number,
  clipToDisc: boolean,
  paint: (x: number, y: number, r: number, out: Px) => void,
): SkinPixels {
  const rgba = new Uint8ClampedArray(size * size * 4);
  // One texel of clear border keeps the soft edge inside the picture.
  const discRadius = (size / 2 - 1) / around;
  const centre = size / 2;
  const out: Px = { r: 0, g: 0, b: 0, a: 0 };
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const x = (column + 0.5 - centre) / discRadius;
      const y = (row + 0.5 - centre) / discRadius;
      const r = Math.hypot(x, y);
      const cover = clipToDisc ? clamp01((1 - r) * discRadius + 0.5) : clamp01((around - r) * discRadius + 0.5);
      if (cover <= 0) {
        continue;
      }
      out.r = 0;
      out.g = 0;
      out.b = 0;
      out.a = 0;
      paint(x, y, Math.min(r, clipToDisc ? 1 : around), out);
      const index = (row * size + column) * 4;
      rgba[index] = out.r;
      rgba[index + 1] = out.g;
      rgba[index + 2] = out.b;
      rgba[index + 3] = Math.round(clamp01(out.a) * cover * 255);
    }
  }
  return { size, discRadius, rgba };
}

// Lays `colour` at opacity `alpha` over `out` (both not premultiplied).
export function over(out: Px, colour: Rgb, alpha: number) {
  const a = clamp01(alpha);
  if (a <= 0) {
    return;
  }
  const below = out.a * (1 - a);
  const total = a + below;
  out.r = (colour[0] * a + out.r * below) / total;
  out.g = (colour[1] * a + out.g * below) / total;
  out.b = (colour[2] * a + out.b * below) / total;
  out.a = total;
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function scale(c: Rgb, k: number): Rgb {
  return [c[0] * k, c[1] * k, c[2] * k];
}

export function modulo(value: number, count: number) {
  return ((value % count) + count) % count;
}

// Smooth value noise in [0, 1] that repeats every `period` along x, so a
// pattern that goes once round the disc has no seam.
export function periodicNoise(x: number, y: number, period: number) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = fade(x - x0);
  const fy = fade(y - y0);
  const ix0 = modulo(x0, period);
  const ix1 = (ix0 + 1) % period;
  const a = hash(ix0, y0);
  const b = hash(ix1, y0);
  const c = hash(ix0, y0 + 1);
  const d = hash(ix1, y0 + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function hash(x: number, y: number) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function fade(t: number) {
  return t * t * (3 - 2 * t);
}

export function smoothstep(edge0: number, edge1: number, value: number) {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function clamp01(value: number) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}
