import test from 'node:test';
import assert from 'node:assert/strict';

import { MARBLE_NAMES, lensRadius, marbleGround, marblePictures } from '../.test-build/render/marble.js';
import { STROBE_RINGS, strobePictures, strobeStillSpin } from '../.test-build/render/strobeDisc.js';
import { SPIN_BLUR_ARCS, SPIN_BLUR_SHUTTER, spinBlurIndex, spinBlurLevels } from '../.test-build/render/spinBlur.js';
import { BALL_SKIN_CHOICES, DEFAULT_SETTINGS, fixedSkinColor } from '../.test-build/sim/settings.js';
import { settingsFromUrl, skinFromUrlParams } from '../.test-build/app/urlSettings.js';
import { FIXED_STEP_SECONDS } from '../.test-build/app/stepClock.js';
import { DEFAULT_LAB_CHOICE, labChoiceFromUrl, labSettings } from '../.test-build/spinLab/labSettings.js';
import { PRESET_TUNING_KEYS, normalizePresetSettings, presetFromSettings } from '../.test-build/sim/presets.js';

const SIZE = 64;

function alphaAt(picture, x, y) {
  return picture.rgba[(y * picture.size + x) * 4 + 3];
}

function colourAt(picture, x, y) {
  const index = (y * picture.size + x) * 4;
  return [...picture.rgba.slice(index, index + 4)];
}

function allPictures() {
  const marbles = MARBLE_NAMES.map((name) => [name, marblePictures(name, SIZE, SIZE)]);
  return [...marbles, ['strobe', strobePictures(SIZE, SIZE)]];
}

test('every skin choice except off is the simple glass, a marble, a recipe skin or the strobe disc', () => {
  assert.deepEqual(BALL_SKIN_CHOICES.filter((choice) => choice !== 'off'),
    ['glass', ...MARBLE_NAMES, 'granite', 'marblestone', 'pebble', 'fur', 'strobe']);
});

test('pattern and light are a disc: clear corners and border, covered centre', () => {
  for (const [name, pictures] of allPictures()) {
    for (const picture of [pictures.pattern, pictures.light]) {
      assert.equal(picture.size, SIZE);
      assert.equal(picture.discRadius, SIZE / 2 - 1);
      for (let x = 0; x < SIZE; x += 1) {
        assert.equal(alphaAt(picture, x, 0), 0, `${name} top row`);
      }
    }
    // The Ball is always seen: never fully clear inside.
    for (let y = 2; y < SIZE - 2; y += 1) {
      assert.ok(alphaAt(pictures.pattern, SIZE / 2, y) > 0, `${name} pattern at row ${y}`);
    }
  }
});

test('the ground reaches past the Ball and lies away from the light (lower right)', () => {
  for (const [name, pictures] of allPictures()) {
    const { ground } = pictures;
    assert.ok(ground.discRadius < SIZE / 2 - 1, name);
    let sumX = 0;
    let sumY = 0;
    let total = 0;
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        const a = alphaAt(ground, x, y);
        sumX += (x - SIZE / 2) * a;
        sumY += (y - SIZE / 2) * a;
        total += a;
      }
    }
    assert.ok(total > 0, name);
    assert.ok(sumX / total > 0 && sumY / total > 0, `${name}: ${sumX / total}, ${sumY / total}`);
    // Past the Ball's edge, toward the lower right.
    const edge = Math.round(SIZE / 2 + ground.discRadius * 0.8);
    assert.ok(alphaAt(ground, edge, edge) > 0, name);
  }
});

test('a pattern is not round in itself, so a turn shows', () => {
  for (const [name, pictures] of allPictures()) {
    const { pattern } = pictures;
    let differs = 0;
    const r = SIZE * 0.3;
    for (let step = 0; step < 16; step += 1) {
      const angle = (step / 16) * 2 * Math.PI;
      const a = colourAt(pattern, Math.round(SIZE / 2 + Math.cos(angle) * r), Math.round(SIZE / 2 + Math.sin(angle) * r));
      const b = colourAt(
        pattern,
        Math.round(SIZE / 2 + Math.cos(angle + Math.PI / 4) * r),
        Math.round(SIZE / 2 + Math.sin(angle + Math.PI / 4) * r),
      );
      if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 60) {
        differs += 1;
      }
    }
    assert.ok(differs >= 3, `${name}: ${differs}`);
  }
});

test('a marble has less white than the first prototype: no near-white pattern texels outside the highlight', () => {
  for (const name of MARBLE_NAMES) {
    const { pattern } = marblePictures(name, SIZE, SIZE);
    let white = 0;
    let covered = 0;
    for (let index = 0; index < pattern.rgba.length; index += 4) {
      if (pattern.rgba[index + 3] < 128) {
        continue;
      }
      covered += 1;
      if (Math.min(pattern.rgba[index], pattern.rgba[index + 1], pattern.rgba[index + 2]) > 200) {
        white += 1;
      }
    }
    assert.ok(white / covered < 0.02, `${name}: ${white} of ${covered}`);
  }
});

test('the glass lens keeps the centre and rim and squeezes toward the rim', () => {
  assert.equal(lensRadius(0), 0);
  assert.ok(Math.abs(lensRadius(1) - 1) < 1e-12);
  assert.equal(lensRadius(0.5, 0), 0.5);
  assert.ok(lensRadius(0.99) - lensRadius(0.95) > lensRadius(0.44) - lensRadius(0.4));
});

test('strobe rings stand still at spins spread over the Ball range, faster inward', () => {
  const spins = STROBE_RINGS.map((ring) => strobeStillSpin(ring.marks, FIXED_STEP_SECONDS));
  // 72 marks: one step turns 2 pi / 72 at 5.24 rad/s.
  assert.ok(Math.abs(spins[0] - (2 * Math.PI * 60) / 72) < 1e-9);
  for (let index = 1; index < spins.length; index += 1) {
    assert.ok(spins[index] > spins[index - 1]);
    assert.ok(STROBE_RINGS[index].outer < STROBE_RINGS[index - 1].inner);
  }
  // Within `Spin drive`'s 40 rad/s.
  assert.ok(spins.at(-1) < 40);
});

test('a strobe ring turned by its still step looks the same', () => {
  const size = 256;
  const { pattern } = strobePictures(size, 64);
  const ring = STROBE_RINGS[3];
  const radius = ((ring.inner + ring.outer) / 2) * pattern.discRadius;
  const step = (2 * Math.PI) / ring.marks;
  let same = 0;
  let marks = 0;
  for (let index = 0; index < 64; index += 1) {
    const angle = (index / 64) * 2 * Math.PI + 0.013;
    const at = (a) => colourAt(pattern, Math.round(size / 2 + Math.cos(a) * radius), Math.round(size / 2 + Math.sin(a) * radius))[0];
    const here = at(angle);
    if (here > 128) {
      marks += 1;
    }
    if (Math.abs(here - at(angle + step)) < 60) {
      same += 1;
    }
  }
  assert.ok(marks > 16 && marks < 48, `marks ${marks}`);
  assert.ok(same >= 56, `same ${same}`);
});

test('spin blur keeps the colour and blends round the circle', () => {
  const { pattern } = marblePictures('swirl', 128, 32);
  const levels = spinBlurLevels(pattern, SPIN_BLUR_ARCS, 64);
  assert.equal(levels.length, SPIN_BLUR_ARCS.length);
  const light = levels[0];
  const heavy = levels.at(-1);
  assert.equal(heavy.size, 64);
  // Covered at the centre, clear at the corner.
  assert.ok(alphaAt(heavy, 32, 32) > 0);
  assert.equal(alphaAt(heavy, 0, 0), 0);
  // Round a ring, a heavy blur varies less than a light one.
  const spread = (picture) => {
    const values = [];
    for (let step = 0; step < 32; step += 1) {
      const angle = (step / 32) * 2 * Math.PI;
      values.push(colourAt(picture, Math.round(32 + Math.cos(angle) * 22), Math.round(32 + Math.sin(angle) * 22))[0]);
    }
    return Math.max(...values) - Math.min(...values);
  };
  assert.ok(spread(heavy) < spread(light), `${spread(heavy)} vs ${spread(light)}`);
});

test('the blurred copy follows the turn of one step', () => {
  assert.equal(spinBlurIndex(0), -1);
  assert.equal(spinBlurIndex(SPIN_BLUR_ARCS[0] / 2), -1);
  assert.equal(spinBlurIndex(SPIN_BLUR_ARCS[0]), 0);
  assert.equal(spinBlurIndex(-SPIN_BLUR_ARCS[4]), 4);
  assert.equal(spinBlurIndex(10), SPIN_BLUR_ARCS.length - 1);
  // 40 rad/s, the fastest `Spin drive`, with the shutter open two steps,
  // picks a copy blurred over more than a radian.
  assert.ok(SPIN_BLUR_ARCS[spinBlurIndex(40 * FIXED_STEP_SECONDS * SPIN_BLUR_SHUTTER)] > 1);
});

test('?skin= and ?spinblur= pick the look; Skin is in presets, the blur is not', () => {
  assert.equal(DEFAULT_SETTINGS.ballSkin, 'off');
  assert.equal(DEFAULT_SETTINGS.ballSkinSpinBlur, 'on');
  for (const name of ['glass', ...MARBLE_NAMES, 'strobe']) {
    assert.equal(settingsFromUrl(DEFAULT_SETTINGS, `?skin=${name}`).ballSkin, name);
  }
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?skin=Swirl').ballSkin, 'swirl');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?skin=jade').ballSkin, 'off');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?fx=swerve&skin=catseye').ballSkin, 'catseye');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?spinblur=off').ballSkinSpinBlur, 'off');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?spinblur=maybe').ballSkinSpinBlur, 'on');
  assert.ok(PRESET_TUNING_KEYS.includes('ballSkin'));
  assert.ok(!PRESET_TUNING_KEYS.includes('ballSkinSpinBlur'));
});

test('a preset keeps its Skin; an old or broken one loads Plain', () => {
  const saved = presetFromSettings({ ...DEFAULT_SETTINGS, ballSkin: 'catseye' });
  assert.equal(saved.ballSkin, 'catseye');
  assert.equal(normalizePresetSettings(saved).ballSkin, 'catseye');
  const { ballSkin: _dropped, ...old } = saved;
  assert.equal(normalizePresetSettings(old).ballSkin, 'off');
  assert.equal(normalizePresetSettings({ ...saved, ballSkin: 'jade' }).ballSkin, 'off');
  for (const choice of BALL_SKIN_CHOICES) {
    assert.equal(normalizePresetSettings({ ...saved, ballSkin: choice }).ballSkin, choice);
  }
});

test('Spin Lab takes the skin and the blur from its URL too', () => {
  assert.equal(DEFAULT_LAB_CHOICE.ballSkin, 'off');
  const choice = labChoiceFromUrl('?skin=strobe&spinblur=off');
  assert.equal(choice.ballSkin, 'strobe');
  assert.equal(labSettings(choice).ballSkin, 'strobe');
  assert.equal(labSettings(choice).ballSkinSpinBlur, 'off');
});

test("the Ball's Skin colours and Gloss: defaults keep today's look; presets keep them; old ones load Marble colors, gloss on", () => {
  assert.equal(DEFAULT_SETTINGS.ballSkinColor, 'own');
  assert.equal(DEFAULT_SETTINGS.ballSkinGloss, 'on');
  assert.ok(PRESET_TUNING_KEYS.includes('ballSkinColor'));
  assert.ok(PRESET_TUNING_KEYS.includes('ballSkinGloss'));
  const saved = presetFromSettings({ ...DEFAULT_SETTINGS, ballSkin: 'swirl', ballSkinColor: 'tint', ballSkinGloss: 'off' });
  const loaded = normalizePresetSettings(saved);
  assert.equal(loaded.ballSkinColor, 'tint');
  assert.equal(loaded.ballSkinGloss, 'off');
  const { ballSkinColor: _a, ballSkinGloss: _b, ...old } = saved;
  assert.equal(normalizePresetSettings(old).ballSkinColor, 'own');
  assert.equal(normalizePresetSettings(old).ballSkinGloss, 'on');
  const odd = normalizePresetSettings({ ...saved, ballSkinColor: 'red', ballSkinGloss: 'dim' });
  assert.equal(odd.ballSkinColor, 'own');
  assert.equal(odd.ballSkinGloss, 'on');
});

test('?skincolor= and ?pskincolor= take palette|marble and the old tint|own; ?gloss= sets the Ball', () => {
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?skincolor=palette').ballSkinColor, 'tint');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?skincolor=Marble').ballSkinColor, 'own');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?skincolor=tint').ballSkinColor, 'tint');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?skincolor=red').ballSkinColor, 'own');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?pskincolor=marble').particleSkinColor, 'own');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?pskincolor=own').particleSkinColor, 'own');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?gloss=off').ballSkinGloss, 'off');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?gloss=off').particleSkinGloss, 'on');
  assert.deepEqual(
    skinFromUrlParams(new URLSearchParams('?skin=glass&skincolor=marble&gloss=off')),
    { ballSkin: 'glass', ballSkinColor: 'own', ballSkinGloss: 'off' },
  );
});

test('a design with one colour way shows that way: only Glass, in the palette', () => {
  assert.equal(fixedSkinColor('glass'), 'tint');
  // Since the dots' simple strobe and onionskin (2026-12-06) they have both ways.
  assert.equal(fixedSkinColor('onionskin'), null);
  assert.equal(fixedSkinColor('strobe'), null);
  assert.equal(fixedSkinColor('swirl'), null);
  assert.equal(fixedSkinColor('catseye'), null);
});

test('Gloss off leaves out only the highlights of a marble and the sheen of the strobe disc', () => {
  for (const name of MARBLE_NAMES) {
    const glossy = marblePictures(name, SIZE, SIZE, true);
    const plain = marblePictures(name, SIZE, SIZE, false);
    assert.deepEqual(plain.pattern, glossy.pattern, name);
    assert.deepEqual(plain.ground, glossy.ground, name);
    assert.notDeepEqual(plain.light, glossy.light, name);
    // The rim shade stays: the light is not empty.
    assert.ok(plain.light.rgba.some((value, index) => index % 4 === 3 && value > 0), name);
  }
  const strobe = strobePictures(SIZE, SIZE, 1.8, false);
  assert.deepEqual(strobe.pattern, strobePictures(SIZE, SIZE).pattern);
  assert.ok(strobe.light.rgba.every((value, index) => index % 4 !== 3 || value === 0));
});

test('the shadow under a palette-tinted skin has no coloured caustic', () => {
  const neutral = marbleGround(null, SIZE);
  for (let index = 0; index < neutral.rgba.length; index += 4) {
    const [r, g, b] = neutral.rgba.slice(index, index + 3);
    assert.ok(r === g && g === b, `texel ${index / 4}: ${r},${g},${b}`);
  }
  // The marble's own ground does carry its glass's colour somewhere.
  const coloured = marblePictures('swirl', SIZE, SIZE).ground;
  assert.ok(coloured.rgba.some((value, index) => index % 4 === 0 && value !== coloured.rgba[index + 1]));
});
