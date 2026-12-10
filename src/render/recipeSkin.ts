// Recipe skins for the Ball: a pattern described by a small JSON recipe (a
// few layers laid one over another) and painted by one general painter,
// instead of a painter written in code for each design (`marble.ts`).
// Granite, marble stone, river pebble and a ball of fur (2026-12-10), chosen
// in the Ball card's `Skin` (spec `Proposed: recipe skins in the Ball card's
// Skin`). Pure: fills RGBA arrays, no DOM, no Pixi.
//
// Like a marble, a recipe skin is three pictures: the pattern (turns with
// the Ball), the light (never turns) and the ground (the shadow). Unlike a
// marble the surface is opaque: the pattern lies on the sphere's surface,
// so seen from above it is squeezed toward the rim, and the light is the
// light of a matte or polished solid, not of glass.

import { type Px, type Rgb, type SkinPixels, clamp01, mix, over, paintPicture, periodicNoise, smoothstep } from './skinPaint';
import { GROUND_TEXTURE_SIZE, MARBLE_LIGHT, marbleGround } from './marble';

// Colours are '#rrggbb'. Every number is in disc radii (radius 1) unless
// said otherwise; `scale` is how many noise cells span one radius.
export type RecipeLayer =
  // One colour over the whole disc.
  | { kind: 'base'; color: string }
  // Soft blotches: smooth noise mapped from the first colour to the second.
  | { kind: 'cloud'; colors: [string, string]; scale: number; octaves?: number; contrast?: number; opacity?: number; seed?: number }
  // Grains: where fine noise passes a threshold. `density` is the share of
  // the surface covered (0 to 1).
  | { kind: 'grain'; color: string; scale: number; density: number; softness?: number; opacity?: number; seed?: number }
  // Thin lines across the disc, bent by noise: the veins of marble, a
  // quartz band in a pebble. `count` lines per radius along `angle`
  // (degrees), `warp` how far noise bends them, `width` their half-width.
  | { kind: 'vein'; color: string; count: number; angle: number; width: number; warp: number; warpScale: number; halo?: number; opacity?: number; seed?: number }
  // Fur: strands lying outward from the middle, where the tips face the
  // eye as fine fuzz, and a ragged soft edge.
  | { kind: 'fur'; colors: [string, string]; strands: number; curl: number; fringe: number; opacity?: number; seed?: number };

export type RecipeLight = {
  // Darkening away from the light, as on a matte sphere (0 to 1).
  shade: number;
  // A broad soft brightening on the lit side (0 to 1).
  sheen: number;
  // A soft highlight, as on polished stone (0 to 1; 0 for none).
  highlight: number;
  // The highlight's size, in radii (the default is about a marble's).
  highlightSize?: number;
};

export type SkinRecipe = {
  name: string;
  layers: readonly RecipeLayer[];
  light: RecipeLight;
  // How far the pattern is squeezed toward the rim, as on a sphere seen
  // from above (0 flat, 1 a sphere). Default 1.
  sphere?: number;
  // How far one stone of this kind differs from the next, for the dots
  // (`varyRecipe`); the Ball always shows the recipe as written.
  vary?: RecipeVary;
};

// The spread of colours among stones of one kind, each a +- range drawn
// once per stone and applied to all of its colours together.
export type RecipeVary = {
  // Brighter or darker, as a share (0.1: up to 10 %).
  lightness: number;
  // Warmer (redder) or cooler (bluer), as a share of red and blue.
  warmth: number;
  // A turn of the hue, in degrees.
  hue: number;
  // Different stones, not shades of one: each stone takes one of these
  // colours for its ground, its other colours keeping their brightness
  // relative to the ground (a mixed river bed).
  kinds?: readonly string[];
  // How far the veins' direction differs, in degrees (+-).
  veinTurn?: number;
};

// The prototype's recipes. Each is plain data, a few hundred bytes as JSON.
export const RECIPE_SKINS = {
  // Grey granite: a pale grey ground, black mica, pinkish feldspar and
  // milky quartz grains, polished.
  granite: {
    name: 'granite',
    layers: [
      { kind: 'base', color: '#9b958f' },
      { kind: 'cloud', colors: ['#88827c', '#b0a9a1'], scale: 2.2, octaves: 3 },
      { kind: 'grain', color: '#c4a093', scale: 17, density: 0.28, softness: 0.04, opacity: 0.8, seed: 1 },
      { kind: 'grain', color: '#ebe7e0', scale: 22, density: 0.22, softness: 0.04, opacity: 0.85, seed: 2 },
      { kind: 'grain', color: '#232120', scale: 30, density: 0.15, softness: 0.03, opacity: 0.95, seed: 3 },
      { kind: 'grain', color: '#3a3735', scale: 55, density: 0.12, softness: 0.05, opacity: 0.6, seed: 9 },
    ],
    light: { shade: 0.45, sheen: 0.08, highlight: 0.3 },
    // One quarry: shades of one grey granite.
    vary: { lightness: 0.1, warmth: 0.06, hue: 8 },
  },
  // White marble with grey veins (Carrara), polished.
  marblestone: {
    name: 'marblestone',
    layers: [
      { kind: 'base', color: '#ece8e2' },
      { kind: 'cloud', colors: ['#d9d4cc', '#f6f4f0'], scale: 1.6, octaves: 4 },
      { kind: 'vein', color: '#7f7b77', count: 0.8, angle: 35, width: 0.014, warp: 0.55, warpScale: 0.9, halo: 0.22, opacity: 0.8, seed: 4 },
      { kind: 'vein', color: '#9d9993', count: 1.6, angle: 70, width: 0.007, warp: 0.4, warpScale: 1.6, halo: 0.12, opacity: 0.55, seed: 5 },
    ],
    light: { shade: 0.35, sheen: 0.07, highlight: 0.38 },
    // One quarry: white stays white; the veins run every way.
    vary: { lightness: 0.04, warmth: 0.05, hue: 6, veinTurn: 90 },
  },
  // A river pebble: dark grey-green, fine grain, one quartz band; dry, so
  // no highlight.
  pebble: {
    name: 'pebble',
    layers: [
      { kind: 'base', color: '#69665f' },
      { kind: 'cloud', colors: ['#575550', '#7d7970'], scale: 1.4, octaves: 3 },
      { kind: 'grain', color: '#8f8b82', scale: 45, density: 0.35, softness: 0.15, opacity: 0.35, seed: 6 },
      { kind: 'vein', color: '#ddd8ce', count: 0.5, angle: -20, width: 0.045, warp: 0.35, warpScale: 1.2, halo: 0.1, opacity: 0.85, seed: 7 },
    ],
    light: { shade: 0.5, sheen: 0.05, highlight: 0 },
    // A river bed: grey, grey-green, ochre, rust and dark stones.
    vary: { lightness: 0.12, warmth: 0.04, hue: 6, veinTurn: 90, kinds: ['#69665f', '#5f6658', '#857456', '#765a4a', '#45433e'] },
  },
  // A ball of cream fur.
  fur: {
    name: 'fur',
    layers: [
      { kind: 'fur', colors: ['#c9b090', '#f3eadb'], strands: 110, curl: 0.6, fringe: 0.14, seed: 8 },
    ],
    light: { shade: 0.5, sheen: 0.06, highlight: 0 },
    // One animal: cream to light fawn.
    vary: { lightness: 0.12, warmth: 0.08, hue: 6 },
  },
} as const satisfies Record<string, SkinRecipe>;

export type RecipeSkinName = keyof typeof RECIPE_SKINS;
export const RECIPE_SKIN_NAMES = Object.keys(RECIPE_SKINS) as RecipeSkinName[];

export type RecipePictures = { pattern: SkinPixels; light: SkinPixels; ground: SkinPixels };

export function recipePictures(recipe: SkinRecipe, size = 512, groundSize = GROUND_TEXTURE_SIZE, gloss = true): RecipePictures {
  return {
    pattern: recipePattern(recipe, size),
    light: recipeLight(recipe, size, gloss),
    ground: marbleGround(null, groundSize),
  };
}

// The pattern alone (it turns with the body).
export function recipePattern(recipe: SkinRecipe, size: number): SkinPixels {
  const sphere = recipe.sphere ?? 1;
  const layers = recipe.layers.map(prepareLayer);
  return paintPicture(size, 1, true, (x, y, r, out) => {
    // Where on the surface this point lies: a sphere seen from above
    // shows its surface squeezed toward the rim.
    const k = r > 1e-6 ? 1 + ((Math.asin(Math.min(r, 1)) * 2) / Math.PI / r - 1) * sphere : 1;
    for (const layer of layers) {
      layer(x * k, y * k, r, out);
    }
  });
}

// The light alone (it never turns).
export function recipeLight(recipe: SkinRecipe, size: number, gloss = true): SkinPixels {
  return paintPicture(size, 1, true, (x, y, r, out) => paintLight(recipe.light, gloss, x, y, r, out));
}

// One stone of the recipe's kind: the same layers with new seeds (another
// pattern), the veins turned, and all colours shifted together within the
// recipe's `vary`. `random` gives numbers in [0, 1); the same sequence
// gives the same stone. A recipe without `vary` keeps its colours.
export function varyRecipe(recipe: SkinRecipe, random: () => number): SkinRecipe {
  const vary = recipe.vary;
  const spread = () => random() * 2 - 1;
  const seedShift = 1 + Math.floor(random() * 9973);
  const kinds = vary?.kinds;
  const kind = kinds && kinds.length > 0 ? hex(kinds[Math.floor(random() * kinds.length) % kinds.length]) : null;
  const lightness = 1 + spread() * (vary?.lightness ?? 0);
  const warmth = spread() * (vary?.warmth ?? 0);
  const hue = spread() * (vary?.hue ?? 0);
  const veinTurn = vary?.veinTurn ?? 0;
  const ground = groundColour(recipe);
  const shift = (colour: string) => {
    let c = hex(colour);
    if (kind && ground) {
      // The ground becomes the stone's kind; the other colours keep their
      // brightness relative to the ground.
      const k = luminance(c) / Math.max(luminance(ground), 1);
      c = [kind[0] * k, kind[1] * k, kind[2] * k];
    }
    c = turnHue(c, hue);
    c = [c[0] * lightness * (1 + warmth), c[1] * lightness, c[2] * lightness * (1 - warmth)];
    return toHex(c);
  };
  const layers = recipe.layers.map((layer): RecipeLayer => {
    const seed = ((layer.kind === 'base' ? 0 : layer.seed ?? 0) + seedShift) % 100000;
    switch (layer.kind) {
      case 'base':
        return { ...layer, color: shift(layer.color) };
      case 'cloud':
        return { ...layer, colors: [shift(layer.colors[0]), shift(layer.colors[1])], seed };
      case 'grain':
        return { ...layer, color: shift(layer.color), seed };
      case 'vein':
        return { ...layer, color: shift(layer.color), angle: layer.angle + spread() * veinTurn, seed };
      case 'fur':
        return { ...layer, colors: [shift(layer.colors[0]), shift(layer.colors[1])], seed };
    }
  });
  return { ...recipe, layers };
}

// The colour of the first `base` layer, the stone's ground.
function groundColour(recipe: SkinRecipe): Rgb | null {
  const base = recipe.layers.find((layer) => layer.kind === 'base');
  return base && base.kind === 'base' ? hex(base.color) : null;
}

function luminance(c: Rgb) {
  return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
}

// Turns the hue by `degrees` round the grey axis, keeping the brightness
// near (a rotation in RGB space).
function turnHue(c: Rgb, degrees: number): Rgb {
  if (degrees === 0) {
    return c;
  }
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const k = (1 - cos) / 3;
  const s = Math.sqrt(1 / 3) * sin;
  return [
    c[0] * (cos + k) + c[1] * (k - s) + c[2] * (k + s),
    c[0] * (k + s) + c[1] * (cos + k) + c[2] * (k - s),
    c[0] * (k - s) + c[1] * (k + s) + c[2] * (cos + k),
  ];
}

function toHex(c: Rgb) {
  const channel = (value: number) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, '0');
  return `#${channel(c[0])}${channel(c[1])}${channel(c[2])}`;
}

type Painter = (x: number, y: number, r: number, out: Px) => void;

function prepareLayer(layer: RecipeLayer): Painter {
  switch (layer.kind) {
    case 'base': {
      const colour = hex(layer.color);
      return (_x, _y, _r, out) => over(out, colour, 1);
    }
    case 'cloud': {
      const a = hex(layer.colors[0]);
      const b = hex(layer.colors[1]);
      const octaves = layer.octaves ?? 3;
      const contrast = layer.contrast ?? 1;
      const opacity = layer.opacity ?? 1;
      const seed = (layer.seed ?? 0) * 101;
      return (x, y, _r, out) => {
        const n = clamp01(0.5 + (fbm(x * layer.scale, y * layer.scale, octaves, seed) - 0.5) * 2 * contrast);
        over(out, mix(a, b, n), opacity);
      };
    }
    case 'grain': {
      const colour = hex(layer.color);
      const softness = layer.softness ?? 0.05;
      const opacity = layer.opacity ?? 1;
      const seed = (layer.seed ?? 0) * 101;
      // The noise's values are spread round 0.5; the threshold that leaves
      // about `density` of the surface above it.
      const threshold = 0.5 + (0.5 - layer.density) * 0.55;
      return (x, y, _r, out) => {
        // Two scales: angular crystals rather than round blobs.
        const n = 0.7 * noise(x * layer.scale + seed, y * layer.scale) + 0.3 * noise(x * layer.scale * 2.3 + seed, y * layer.scale * 2.3 + 50);
        const amount = smoothstep(threshold - softness, threshold + softness, n);
        if (amount > 0) {
          over(out, colour, amount * opacity);
        }
      };
    }
    case 'vein': {
      const colour = hex(layer.color);
      const opacity = layer.opacity ?? 1;
      const seed = (layer.seed ?? 0) * 101;
      const angle = (layer.angle * Math.PI) / 180;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      return (x, y, _r, out) => {
        const along = x * cos + y * sin;
        const bend = (fbm(x * layer.warpScale, y * layer.warpScale, 4, seed) - 0.5) * 2 * layer.warp;
        const f = (along + bend) * layer.count;
        // Distance to the nearest line, in radii.
        const distance = Math.abs(f - Math.round(f)) / Math.max(layer.count, 1e-6);
        // The line fades in and out along its length, as real veins do.
        const strength = smoothstep(0.3, 0.6, fbm(x * 1.7 + 9, y * 1.7, 2, seed + 7));
        const line = 1 - smoothstep(layer.width * 0.4, layer.width, distance);
        // A soft cloud round the line, where the mineral bled into the stone.
        const halo = (layer.halo ?? 0) * (1 - smoothstep(0, layer.width * 9, distance));
        const amount = Math.max(line, halo) * strength * opacity;
        if (amount > 0) {
          over(out, colour, amount);
        }
      };
    }
    case 'fur': {
      const dark = hex(layer.colors[0]);
      const light = hex(layer.colors[1]);
      const opacity = layer.opacity ?? 1;
      const seed = (layer.seed ?? 0) * 101;
      return (x, y, r, out) => {
        // The strands lie outward from the middle, curled by slow noise.
        const curl = (fbm(x * 1.3, y * 1.3, 2, seed) - 0.5) * 2 * layer.curl;
        const angle = Math.atan2(y, x) + curl;
        const around = (angle / (2 * Math.PI)) * layer.strands;
        // Long along the strand, narrow across it.
        const strand = 0.6 * periodicNoise(around, r * 3 + seed, layer.strands) +
          0.4 * periodicNoise(around * 2.7, r * 6 + seed + 30, Math.round(layer.strands * 2.7));
        // In the middle the tips face the eye: fine fuzz, no direction.
        const fuzz = 0.55 * noise(x * 40 + seed, y * 40) + 0.45 * noise(x * 90 + seed, y * 90 + 20);
        const lying = smoothstep(0.05, 0.7, r);
        const value = strand * lying + fuzz * (1 - lying);
        // Deeper between the strands (the shade of the undercoat).
        over(out, mix(dark, light, smoothstep(0.2, 0.85, value)), opacity);
        // The ragged edge: toward the rim only the longer strands reach.
        const reach = 1 - layer.fringe * (1 - value);
        out.a *= 1 - smoothstep(reach - 0.06, reach + 0.02, r);
      };
    }
  }
}

function paintLight(light: RecipeLight, gloss: boolean, x: number, y: number, r: number, out: Px) {
  const { dirX, dirY } = MARBLE_LIGHT;
  // Lambert shade on a sphere lit from the upper left and a little above.
  const z = Math.sqrt(Math.max(0, 1 - r * r));
  const lz = 0.75;
  const lxy = Math.sqrt(1 - lz * lz);
  const lit = clamp01(x * dirX * lxy + y * dirY * lxy + z * lz);
  over(out, [0, 0, 0], light.shade * (1 - lit) ** 1.5);
  const sheenDistance = Math.hypot(x - dirX * 0.35, y - dirY * 0.35);
  over(out, [255, 255, 255], light.sheen * Math.exp(-((sheenDistance / 0.45) ** 2)));
  if (!gloss || light.highlight <= 0) {
    return;
  }
  // Polished: a soft broad highlight (faint and wide; see marble.ts).
  const size = light.highlightSize ?? 0.16;
  const hx = x - dirX * 0.5;
  const hy = y - dirY * 0.5;
  const along = (hx * dirX + hy * dirY) / (size * 0.65);
  const across = (-hx * dirY + hy * dirX) / size;
  over(out, [255, 255, 255], light.highlight * (1 - smoothstep(0.2, 1, Math.hypot(along, across))));
}

// Value noise in [0, 1], not repeating within any range the skins use.
function noise(x: number, y: number) {
  return periodicNoise(x, y, 1 << 20);
}

function fbm(x: number, y: number, octaves: number, seed: number) {
  let sum = 0;
  let weight = 0;
  let amplitude = 1;
  let frequency = 1;
  for (let octave = 0; octave < octaves; octave += 1) {
    sum += amplitude * noise(x * frequency + seed + octave * 37, y * frequency + octave * 11);
    weight += amplitude;
    amplitude *= 0.5;
    frequency *= 2.03;
  }
  return sum / weight;
}

function hex(value: string): Rgb {
  const n = Number.parseInt(value.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

