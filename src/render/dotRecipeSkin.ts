// Recipe skins on the dots, each dot its own stone (spec `Proposed: recipe
// skins on the dots, each dot its own stone`). All dots are drawn in one
// batch, which takes one picture; so several stones of the recipe's kind
// (`varyRecipe`) are painted side by side into one picture (an atlas), and
// each dot shows one of them, turned by its own angle and mirrored for
// half of the dots. The light is one picture for all. Pure: no DOM, no Pixi.
//
// Which dot shows which stone comes from a draw (`seed`): drawn anew when
// the skin is drawn fresh, kept while playing.

import { type SkinPixels } from './skinPaint';
import { RECIPE_SKINS, recipeLight, recipePattern, varyRecipe, type RecipeSkinName } from './recipeSkin';

// Stones painted for the usual dot sizes, and for large dots (texture size
// `DOT_RECIPE_LARGE_TEXELS` and over), where painting costs more.
export const DOT_RECIPE_VARIANTS = 8;
export const DOT_RECIPE_LARGE_VARIANTS = 4;
export const DOT_RECIPE_LARGE_TEXELS = 256;
// Stones per row of the atlas.
const ATLAS_COLUMNS = 4;

export function dotRecipeVariantCount(texels: number) {
  return texels >= DOT_RECIPE_LARGE_TEXELS ? DOT_RECIPE_LARGE_VARIANTS : DOT_RECIPE_VARIANTS;
}

// An atlas of `count` square cells, `cell` texels wide, `columns` to a row.
// Each cell holds one stone's disc, `discRadius` texels in radius, centred,
// with clear texels round it so that smaller mip levels do not mix
// neighbours.
export type DotRecipeAtlas = {
  width: number;
  height: number;
  cell: number;
  columns: number;
  count: number;
  discRadius: number;
  rgba: Uint8ClampedArray;
};

export type DotRecipePictures = { pattern: DotRecipeAtlas; light: SkinPixels };

// The dots' pictures for a recipe: `count` stones of `texels` each, from
// the draw `seed`, and the light at the same size.
export function dotRecipePictures(
  name: RecipeSkinName,
  texels: number,
  seed: number,
  gloss = true,
  count = dotRecipeVariantCount(texels),
): DotRecipePictures {
  const recipe = RECIPE_SKINS[name];
  const random = seededRandom(seed);
  // The disc keeps its size in texels; the cell adds a clear margin.
  const margin = Math.max(2, Math.round(texels / 16));
  const cell = texels + 2 * margin;
  const columns = Math.min(ATLAS_COLUMNS, count);
  const rows = Math.ceil(count / columns);
  const width = columns * cell;
  const height = rows * cell;
  const rgba = new Uint8ClampedArray(width * height * 4);
  let discRadius = texels / 2;
  for (let index = 0; index < count; index += 1) {
    const stone = recipePattern(varyRecipe(recipe, random), texels);
    discRadius = stone.discRadius;
    const left = (index % columns) * cell + margin;
    const top = Math.floor(index / columns) * cell + margin;
    for (let row = 0; row < texels; row += 1) {
      const from = row * texels * 4;
      rgba.set(stone.rgba.subarray(from, from + texels * 4), ((top + row) * width + left) * 4);
    }
  }
  return {
    pattern: { width, height, cell, columns, count, discRadius, rgba },
    light: recipeLight(recipe, texels, gloss),
  };
}

// One dot's look in a draw: which stone, its own turn (radians) and
// whether it is mirrored. The same draw and dot always give the same look,
// so a change of `Count` keeps the looks of the dots that stay.
export type DotLook = { variant: number; turn: number; mirror: boolean };

export function dotLook(seed: number, index: number, count: number): DotLook {
  const h = mix32(Math.imul(index + 1, 0x9e3779b1) ^ mix32(seed));
  const h2 = mix32(h ^ 0x85ebca6b);
  return {
    variant: (h >>> 0) % count,
    turn: ((h2 >>> 8) / 0x1000000) * Math.PI * 2,
    mirror: (h2 & 1) === 1,
  };
}

// A new draw: a whole number from Math.random, kept small so that it reads
// well in the overlay and in `?pseed=`.
export function newDotSkinSeed() {
  return 1 + Math.floor(Math.random() * 999999);
}

// Numbers in [0, 1) from a seed (mulberry32).
export function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mix32(value: number) {
  let h = value | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}
