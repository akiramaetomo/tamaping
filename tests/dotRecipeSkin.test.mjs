import test from 'node:test';
import assert from 'node:assert/strict';

import { RECIPE_SKINS, RECIPE_SKIN_NAMES, recipePictures, varyRecipe } from '../.test-build/render/recipeSkin.js';
import {
  DOT_RECIPE_LARGE_TEXELS,
  DOT_RECIPE_LARGE_VARIANTS,
  DOT_RECIPE_VARIANTS,
  dotLook,
  dotRecipePictures,
  dotRecipeVariantCount,
  seededRandom,
} from '../.test-build/render/dotRecipeSkin.js';
import { packSkinSheet } from '../.test-build/render/skinSheet.js';
import { BALL_SKIN_CHOICES, DEFAULT_SETTINGS, PARTICLE_SKIN_CHOICES, fixedSkinColor } from '../.test-build/sim/settings.js';
import { particleSkinSeedFromUrl, settingsFromUrl } from '../.test-build/app/urlSettings.js';

const TEXELS = 48;

function colours(recipe) {
  return recipe.layers.flatMap((layer) => (layer.colors ? [...layer.colors] : [layer.color]));
}

function rgb(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function cell(atlas, index) {
  const left = (index % atlas.columns) * atlas.cell;
  const top = Math.floor(index / atlas.columns) * atlas.cell;
  const out = [];
  for (let row = 0; row < atlas.cell; row += 1) {
    const from = ((top + row) * atlas.width + left) * 4;
    out.push(...atlas.rgba.subarray(from, from + atlas.cell * 4));
  }
  return out;
}

function alphaAt(atlas, x, y) {
  return atlas.rgba[(y * atlas.width + x) * 4 + 3];
}

test('the dots offer the Ball\'s skins, recipes in their own colours', () => {
  assert.deepEqual([...PARTICLE_SKIN_CHOICES], [...BALL_SKIN_CHOICES]);
  for (const name of RECIPE_SKIN_NAMES) {
    assert.ok(PARTICLE_SKIN_CHOICES.includes(name), name);
    assert.equal(fixedSkinColor(name), 'own', name);
  }
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?pskin=Pebble').particleSkin, 'pebble');
});

test('a varied stone keeps the recipe\'s form and changes its seeds and colours', () => {
  for (const name of RECIPE_SKIN_NAMES) {
    const recipe = RECIPE_SKINS[name];
    const a = varyRecipe(recipe, seededRandom(1));
    const again = varyRecipe(recipe, seededRandom(1));
    const b = varyRecipe(recipe, seededRandom(2));
    assert.deepEqual(a, again, `${name}: same draw, same stone`);
    assert.notDeepEqual(a, b, `${name}: another draw, another stone`);
    assert.deepEqual(a.layers.map((layer) => layer.kind), recipe.layers.map((layer) => layer.kind), name);
    assert.deepEqual(a.light, recipe.light, `${name}: the light is the same for all`);
    for (const colour of colours(a)) {
      assert.match(colour, /^#[0-9a-f]{6}$/, name);
    }
  }
});

test('the colours stay within the recipe\'s range', () => {
  // Granite: shades of one grey (lightness 10 %, warmth 6 %, hue 8 degrees).
  const ground = rgb(RECIPE_SKINS.granite.layers[0].color);
  const groundSum = ground[0] + ground[1] + ground[2];
  const random = seededRandom(7);
  for (let index = 0; index < 50; index += 1) {
    const stone = rgb(varyRecipe(RECIPE_SKINS.granite, random).layers[0].color);
    const sum = stone[0] + stone[1] + stone[2];
    assert.ok(Math.abs(sum / groundSum - 1) < 0.13, `granite brightness ${sum} vs ${groundSum}`);
  }
  // Pebble: a river bed, where the stones' grounds are of several kinds.
  const grounds = new Set();
  const pebbles = seededRandom(3);
  for (let index = 0; index < 40; index += 1) {
    const [r, g, b] = rgb(varyRecipe(RECIPE_SKINS.pebble, pebbles).layers[0].color);
    grounds.add(r > b + 30 ? 'warm' : r + g + b < 220 ? 'dark' : 'grey');
  }
  assert.deepEqual([...grounds].sort(), ['dark', 'grey', 'warm']);
});

test('the Ball\'s pictures are painted as before (no draw)', () => {
  // The varied fields are optional: the recipe as written paints the same
  // as a recipe without `vary`.
  for (const name of RECIPE_SKIN_NAMES) {
    const { vary: _vary, ...plain } = RECIPE_SKINS[name];
    assert.deepEqual(recipePictures(RECIPE_SKINS[name], 32, 16).pattern.rgba, recipePictures(plain, 32, 16).pattern.rgba, name);
  }
});

test('the sheet holds the stones and the light side by side, each a disc with a clear margin', () => {
  for (const name of RECIPE_SKIN_NAMES) {
    const { stones, light } = dotRecipePictures(name, TEXELS, 11);
    assert.equal(stones.length, DOT_RECIPE_VARIANTS, name);
    const atlas = packSkinSheet([...stones, light]);
    assert.equal(atlas.count, DOT_RECIPE_VARIANTS + 1, name);
    assert.equal(atlas.discRadius, light.discRadius, name);
    assert.equal(atlas.width, atlas.columns * atlas.cell, name);
    assert.equal(atlas.height, Math.ceil(atlas.count / atlas.columns) * atlas.cell, name);
    assert.ok(atlas.cell > TEXELS, `${name}: a margin round each stone`);
    assert.equal(light.size, TEXELS, name);
    const cells = [];
    for (let index = 0; index < atlas.count; index += 1) {
      const left = (index % atlas.columns) * atlas.cell;
      const top = Math.floor(index / atlas.columns) * atlas.cell;
      const middle = Math.floor(atlas.cell / 2);
      assert.ok(index === stones.length || alphaAt(atlas, left + middle, top + middle) === 255, `${name} ${index}: opaque middle`);
      assert.equal(alphaAt(atlas, left, top), 0, `${name} ${index}: clear corner`);
      cells.push(cell(atlas, index).join(','));
    }
    assert.equal(new Set(cells).size, atlas.count, `${name}: no two stones alike`);
  }
});

test('the same draw paints the same stones; another draw others', () => {
  const a = dotRecipePictures('granite', 32, 5).stones.map((stone) => stone.rgba);
  const b = dotRecipePictures('granite', 32, 5).stones.map((stone) => stone.rgba);
  const c = dotRecipePictures('granite', 32, 6).stones.map((stone) => stone.rgba);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('large dots paint fewer stones', () => {
  assert.equal(dotRecipeVariantCount(128), DOT_RECIPE_VARIANTS);
  assert.equal(dotRecipeVariantCount(DOT_RECIPE_LARGE_TEXELS), DOT_RECIPE_LARGE_VARIANTS);
  assert.ok(DOT_RECIPE_LARGE_VARIANTS < DOT_RECIPE_VARIANTS);
});

test('each dot keeps its look within a draw; the looks spread over all stones', () => {
  const counts = new Array(DOT_RECIPE_VARIANTS).fill(0);
  let mirrored = 0;
  const turns = [];
  for (let index = 0; index < 4000; index += 1) {
    const look = dotLook(42, index, DOT_RECIPE_VARIANTS);
    assert.deepEqual(look, dotLook(42, index, DOT_RECIPE_VARIANTS));
    counts[look.variant] += 1;
    mirrored += look.mirror ? 1 : 0;
    turns.push(look.turn);
    assert.ok(look.turn >= 0 && look.turn < Math.PI * 2);
  }
  for (const count of counts) {
    assert.ok(count > 350 && count < 650, `stones ${counts}`);
  }
  assert.ok(mirrored > 1700 && mirrored < 2300, `mirrored ${mirrored}`);
  assert.ok(Math.max(...turns) - Math.min(...turns) > 6, 'turns all round');
  // Another draw gives most dots another look.
  let same = 0;
  for (let index = 0; index < 400; index += 1) {
    same += dotLook(42, index, DOT_RECIPE_VARIANTS).variant === dotLook(43, index, DOT_RECIPE_VARIANTS).variant ? 1 : 0;
  }
  assert.ok(same < 100, `same stone in another draw: ${same} of 400`);
});

test('?pseed= fixes the draw; other values are ignored', () => {
  assert.equal(particleSkinSeedFromUrl(new URLSearchParams('pseed=12')), 12);
  assert.equal(particleSkinSeedFromUrl(new URLSearchParams('pseed=0')), null);
  assert.equal(particleSkinSeedFromUrl(new URLSearchParams('pseed=-3')), null);
  assert.equal(particleSkinSeedFromUrl(new URLSearchParams('pseed=1.5')), null);
  assert.equal(particleSkinSeedFromUrl(new URLSearchParams('pseed=abc')), null);
  assert.equal(particleSkinSeedFromUrl(new URLSearchParams('')), null);
});
