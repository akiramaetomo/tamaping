import test from 'node:test';
import assert from 'node:assert/strict';

import { RECIPE_SKINS, RECIPE_SKIN_NAMES, recipePictures } from '../.test-build/render/recipeSkin.js';
import { ballSkinFromUrl } from '../.test-build/app/urlSettings.js';
import { BALL_SKIN_CHOICES, RECIPE_SKIN_CHOICES, fixedSkinColor, skinHasGloss } from '../.test-build/sim/settings.js';

const SIZE = 64;

function alphaAt(picture, x, y) {
  return picture.rgba[(y * picture.size + x) * 4 + 3];
}

test('every recipe paints an opaque middle and a clear corner', () => {
  for (const name of RECIPE_SKIN_NAMES) {
    const { pattern, light, ground } = recipePictures(RECIPE_SKINS[name], SIZE, 32);
    assert.equal(pattern.size, SIZE, name);
    assert.equal(alphaAt(pattern, SIZE / 2, SIZE / 2), 255, `${name} middle`);
    assert.equal(alphaAt(pattern, 0, 0), 0, `${name} corner`);
    assert.ok(light.rgba.length === SIZE * SIZE * 4 && ground.size === 32, name);
  }
});

test('recipes are small plain data', () => {
  for (const name of RECIPE_SKIN_NAMES) {
    const json = JSON.stringify(RECIPE_SKINS[name]);
    assert.deepEqual(JSON.parse(json), RECIPE_SKINS[name]);
    assert.ok(json.length < 1200, `${name} ${json.length} bytes`);
  }
});

test('gloss off leaves out the highlight of a polished stone only', () => {
  const on = recipePictures(RECIPE_SKINS.marblestone, SIZE, 32, true).light.rgba;
  const off = recipePictures(RECIPE_SKINS.marblestone, SIZE, 32, false).light.rgba;
  assert.notDeepEqual(on, off);
  const pebbleOn = recipePictures(RECIPE_SKINS.pebble, SIZE, 32, true).light.rgba;
  const pebbleOff = recipePictures(RECIPE_SKINS.pebble, SIZE, 32, false).light.rgba;
  assert.deepEqual(pebbleOn, pebbleOff);
});

test('the Skin choices name every recipe, in their own colours', () => {
  assert.deepEqual([...RECIPE_SKIN_CHOICES], RECIPE_SKIN_NAMES);
  for (const name of RECIPE_SKIN_NAMES) {
    assert.ok(BALL_SKIN_CHOICES.includes(name), name);
    assert.equal(fixedSkinColor(name), 'own', name);
  }
  assert.equal(BALL_SKIN_CHOICES.at(-1), 'strobe');
});

test('Gloss has no effect on the skins without a highlight only', () => {
  assert.deepEqual(BALL_SKIN_CHOICES.filter((choice) => !skinHasGloss(choice)), ['pebble', 'fur']);
  for (const name of RECIPE_SKIN_NAMES) {
    assert.equal(skinHasGloss(name), RECIPE_SKINS[name].light.highlight > 0, name);
  }
});

test('?skin= takes the recipe skins; ?rskin= is gone', () => {
  assert.equal(ballSkinFromUrl(new URLSearchParams('skin=Granite')), 'granite');
  assert.equal(ballSkinFromUrl(new URLSearchParams('skin=marblestone')), 'marblestone');
  assert.equal(ballSkinFromUrl(new URLSearchParams('rskin=fur')), null);
});
