import test from 'node:test';
import assert from 'node:assert/strict';

import { DOT_MARBLE, DOT_MARBLE_NAMES, DOT_MARBLE_TEXTURE_SIZE, dotMarbleColorFor, dotMarblePictures } from '../.test-build/render/dotMarble.js';
import { DEFAULT_SETTINGS, PARTICLE_SKIN_CHOICES, RECIPE_SKIN_CHOICES, skinHasClearGlass } from '../.test-build/sim/settings.js';
import { PRESET_TUNING_KEYS, normalizePresetSettings, presetFromSettings } from '../.test-build/sim/presets.js';
import { settingsFromUrl, skinFromUrlParams } from '../.test-build/app/urlSettings.js';

const COLORS = ['tint', 'own'];

function texel(picture, x, y) {
  const index = (y * picture.size + x) * 4;
  return [...picture.rgba.slice(index, index + 4)];
}

// Summed difference between a picture and itself turned a quarter turn:
// small for a design that looks the same at every angle, large for one whose
// turn can be seen.
function quarterTurnDifference(picture) {
  const { size } = picture;
  let total = 0;
  let covered = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const a = texel(picture, x, y);
      const b = texel(picture, size - 1 - y, x);
      for (let channel = 0; channel < 4; channel += 1) {
        total += Math.abs(a[channel] - b[channel]);
      }
      covered += a[3] > 0 ? 1 : 0;
    }
  }
  return total / (covered * 4 * 255);
}

test('every particle skin choice except off is a dot marble design or a recipe skin', () => {
  assert.deepEqual(
    PARTICLE_SKIN_CHOICES.filter((choice) => choice !== 'off' && !RECIPE_SKIN_CHOICES.includes(choice)),
    [...DOT_MARBLE_NAMES],
  );
  assert.deepEqual(DOT_MARBLE_NAMES, ['glass', 'swirl', 'catseye', 'onionskin', 'strobe']);
});

test('dot marble pictures are a disc at 128 texels: clear corners, covered centre', () => {
  for (const name of DOT_MARBLE_NAMES) {
    for (const color of COLORS) {
      const pictures = dotMarblePictures(name, color);
      for (const picture of [pictures.pattern, pictures.light]) {
        assert.equal(picture.size, DOT_MARBLE_TEXTURE_SIZE);
        assert.equal(picture.discRadius, DOT_MARBLE_TEXTURE_SIZE / 2 - 1);
        assert.equal(texel(picture, 0, 0)[3], 0, `${name}:${color} corner`);
        assert.equal(texel(picture, 4, 4)[3], 0, `${name}:${color} inner corner`);
      }
      const centre = DOT_MARBLE_TEXTURE_SIZE / 2;
      assert.ok(texel(pictures.pattern, centre, centre)[3] > 100, `${name}:${color} centre covered`);
    }
  }
});

test('a filled marble has no clear part inside the disc and keeps its colours', () => {
  for (const name of DOT_MARBLE_NAMES) {
    for (const color of COLORS) {
      for (const size of [32, 128]) {
        const glass = dotMarblePictures(name, color, size, true).pattern;
        const half = dotMarblePictures(name, color, size, true, 0.5).pattern;
        const solid = dotMarblePictures(name, color, size, true, 1).pattern;
        for (let y = 0; y < size; y += 1) {
          for (let x = 0; x < size; x += 1) {
            const at = `${name}:${color} ${size} ${x},${y}`;
            const a = texel(glass, x, y);
            const b = texel(solid, x, y);
            assert.deepEqual([...b].slice(0, 3), [...a].slice(0, 3), `${at} colour`);
            assert.ok(a[3] <= texel(half, x, y)[3] && texel(half, x, y)[3] <= b[3], `${at} rises`);
            if (Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) < solid.discRadius - 1) {
              assert.equal(b[3], 255, `${at} solid`);
            }
          }
        }
      }
    }
  }
});

test('the glass can be set apart: the eye stays as dense, the glass goes from clear to opaque', () => {
  const size = 128;
  const middle = size / 2;
  const opaque = dotMarblePictures('catseye', 'tint', size, true, 0, { density: 1, edge: 'dark' });
  for (const edge of ['dark', 'faint', 'bright']) {
    const pictures = [0, 0.3, 0.6, 1].map((density) => dotMarblePictures('catseye', 'tint', size, true, 0, { density, edge }));
    for (const { pattern } of pictures) {
      assert.ok(texel(pattern, middle, middle + 6)[3] > 0.9 * 255, `${edge}: the eye`);
    }
    // The glass beside the eye, 0.62 of the radius up.
    const beside = pictures.map(({ pattern }) => texel(pattern, middle, middle - 39)[3] / 255);
    assert.ok(beside[0] < 0.1 && Math.abs(beside[1] - 0.3) < 0.1, `${edge}: ${beside}`);
    assert.ok(beside[1] < beside[2] && beside[2] < beside[3] && beside[3] === 1, `${edge}: ${beside}`);
    assert.deepEqual(pictures[3], opaque, `${edge}: opaque glass has one look`);
  }
  // Clear glass keeps a rim, far less dense than the dark one.
  const rim = (edge) => texel(dotMarblePictures('catseye', 'tint', size, true, 0, { density: 0, edge }).pattern, middle, 4)[3] / 255;
  assert.ok(rim('faint') > 0.05 && rim('faint') < rim('bright') && rim('bright') < rim('dark'), `${['faint', 'bright', 'dark'].map(rim)}`);
});

test('Glass is in presets, 30% by default, and lives only on marbles with clear glass', () => {
  assert.equal(DEFAULT_SETTINGS.particleSkinGlass, 0.3);
  const saved = presetFromSettings({ ...DEFAULT_SETTINGS, particleSkinGlass: 0.65 });
  assert.equal(normalizePresetSettings(saved).particleSkinGlass, 0.65);
  assert.equal(normalizePresetSettings({ ...saved, particleSkinGlass: 7 }).particleSkinGlass, 1);
  const { particleSkinGlass: _glass, ...old } = saved;
  assert.equal(normalizePresetSettings(old).particleSkinGlass, 0.3);
  assert.deepEqual(PARTICLE_SKIN_CHOICES.filter(skinHasClearGlass), ['glass', 'swirl', 'catseye']);
});

test('way A (tint) draws in greys only, so the dot colour sets the hue', () => {
  for (const name of DOT_MARBLE_NAMES) {
    const { pattern, light } = dotMarblePictures(name, 'tint', 64);
    for (const picture of [pattern, light]) {
      for (let index = 0; index < picture.rgba.length; index += 4) {
        if (picture.rgba[index + 3] === 0) {
          continue;
        }
        const [r, g, b] = picture.rgba.slice(index, index + 3);
        assert.ok(Math.abs(r - g) <= 1 && Math.abs(g - b) <= 1, `${name} grey at ${index / 4}: ${r},${g},${b}`);
      }
    }
  }
});

test('way B (own) has the marbles\' own colours; glass has no way B', () => {
  assert.equal(dotMarbleColorFor('glass', 'own'), 'tint');
  assert.equal(dotMarbleColorFor('swirl', 'own'), 'own');
  assert.deepEqual(dotMarblePictures('glass', 'own', 32), dotMarblePictures('glass', 'tint', 32));
  for (const name of ['swirl', 'catseye', 'onionskin']) {
    const { pattern } = dotMarblePictures(name, 'own', 64);
    let coloured = 0;
    for (let index = 0; index < pattern.rgba.length; index += 4) {
      const [r, g, b, a] = pattern.rgba.slice(index, index + 4);
      if (a > 0 && Math.max(r, g, b) - Math.min(r, g, b) > 60) {
        coloured += 1;
      }
    }
    assert.ok(coloured > 200, `${name} coloured texels: ${coloured}`);
  }
});

test('swirl and catseye show their turn, also at 16 px; glass looks the same at every angle', () => {
  for (const size of [DOT_MARBLE_TEXTURE_SIZE, 16]) {
    for (const color of COLORS) {
      const turn = (name) => quarterTurnDifference(dotMarblePictures(name, color, size).pattern);
      assert.ok(turn('glass') < 0.01, `glass ${color} ${size}: ${turn('glass')}`);
      assert.ok(turn('swirl') > 0.05, `swirl ${color} ${size}: ${turn('swirl')}`);
      assert.ok(turn('catseye') > 0.05, `catseye ${color} ${size}: ${turn('catseye')}`);
      assert.ok(turn('onionskin') > 0.05, `onionskin ${color} ${size}: ${turn('onionskin')}`);
    }
  }
});

test('onionskin way A has white milk that turns with it; no other design has milk', () => {
  for (const name of DOT_MARBLE_NAMES) {
    for (const color of COLORS) {
      const { milk } = dotMarblePictures(name, color, 64);
      assert.equal(milk !== null, name === 'onionskin' && color === 'tint', `${name}:${color}`);
    }
  }
  for (const size of [DOT_MARBLE_TEXTURE_SIZE, 16]) {
    const { milk } = dotMarblePictures('onionskin', 'tint', size);
    assert.equal(milk.size, size);
    assert.equal(texel(milk, 0, 0)[3], 0);
    let milky = 0;
    let faint = 0;
    let covered = 0;
    for (let index = 0; index < milk.rgba.length; index += 4) {
      const [r, g, b, a] = milk.rgba.slice(index, index + 4);
      if (a === 0) {
        continue;
      }
      covered += 1;
      assert.deepEqual([r, g, b], [255, 255, 255], `milk is white at ${index / 4}`);
      milky += a > 0.35 * 255 ? 1 : 0;
      faint += a < 0.2 * 255 ? 1 : 0;
    }
    // Milky panels and coloured ones, both in good share.
    assert.ok(milky > 0.2 * covered && faint > 0.2 * covered, `${size}: milky ${milky}, faint ${faint} of ${covered}`);
    assert.ok(quarterTurnDifference(milk) > 0.05, `milk ${size}: ${quarterTurnDifference(milk)}`);
  }
});

test('?pskin= and ?pskincolor= choose the dot marble; unknown values keep the defaults', () => {
  assert.equal(DEFAULT_SETTINGS.particleSkin, 'off');
  assert.equal(DEFAULT_SETTINGS.particleSkinColor, 'tint');
  const swirl = settingsFromUrl(DEFAULT_SETTINGS, '?pskin=Swirl&pskincolor=own');
  assert.equal(swirl.particleSkin, 'swirl');
  assert.equal(swirl.particleSkinColor, 'own');
  const unknown = settingsFromUrl(DEFAULT_SETTINGS, '?pskin=jade&pskincolor=red');
  assert.equal(unknown.particleSkin, 'off');
  assert.equal(unknown.particleSkinColor, 'tint');
});

test("the dots' Skin, Skin color and Gloss are saved with a preset", () => {
  for (const key of ['particleSkin', 'particleSkinColor', 'particleSkinGloss']) {
    assert.ok(PRESET_TUNING_KEYS.includes(key), key);
  }
  const saved = presetFromSettings({
    ...DEFAULT_SETTINGS,
    particleSkin: 'swirl',
    particleSkinColor: 'own',
    particleSkinGloss: 'off',
  });
  const loaded = normalizePresetSettings(saved);
  assert.equal(loaded.particleSkin, 'swirl');
  assert.equal(loaded.particleSkinColor, 'own');
  assert.equal(loaded.particleSkinGloss, 'off');
  for (const choice of PARTICLE_SKIN_CHOICES) {
    assert.equal(normalizePresetSettings({ ...saved, particleSkin: choice }).particleSkin, choice);
  }
  // A preset from before the rows loads as today's look.
  const { particleSkin: _a, particleSkinColor: _b, particleSkinGloss: _c, ...old } = saved;
  const oldLoaded = normalizePresetSettings(old);
  assert.equal(oldLoaded.particleSkin, 'off');
  assert.equal(oldLoaded.particleSkinColor, 'tint');
  assert.equal(oldLoaded.particleSkinGloss, 'on');
  // Unknown values fall back the same way.
  const odd = normalizePresetSettings({ ...saved, particleSkin: 'jade', particleSkinColor: 'red', particleSkinGloss: 'dim' });
  assert.equal(odd.particleSkin, 'off');
  assert.equal(odd.particleSkinColor, 'tint');
  assert.equal(odd.particleSkinGloss, 'on');
});

test("the URL's dot skin values lie over a restored work, and only the ones given", () => {
  assert.deepEqual(skinFromUrlParams(new URLSearchParams('')), {});
  assert.deepEqual(skinFromUrlParams(new URLSearchParams('?pskin=catseye')), { particleSkin: 'catseye' });
  assert.deepEqual(
    skinFromUrlParams(new URLSearchParams('?pskin=swirl&pskincolor=own&pgloss=off')),
    { particleSkin: 'swirl', particleSkinColor: 'own', particleSkinGloss: 'off' },
  );
  assert.deepEqual(skinFromUrlParams(new URLSearchParams('?pskin=jade&pgloss=dim')), {});
});

test('?fx=marbles opens a few large round dots that collide', () => {
  const settings = settingsFromUrl(DEFAULT_SETTINGS, '?fx=marbles&pskin=catseye');
  assert.equal(settings.particleCount, 60);
  assert.equal(settings.particleRadius, 20);
  assert.equal(settings.particleShape, 'circle');
  assert.equal(settings.collisionMode, 'collision-physical');
  assert.equal(settings.gravityMode, 'none');
  assert.equal(settings.particleSkin, 'catseye');
});

test('?fx=crowd opens the default crowd unchanged and without the working state', async () => {
  const { workingStateAllowed } = await import('../.test-build/app/workingState.js');
  assert.deepEqual(settingsFromUrl(DEFAULT_SETTINGS, '?fx=crowd'), DEFAULT_SETTINGS);
  assert.equal(workingStateAllowed('?fx=crowd&pskin=swirl'), false);
  // `?pskin=` alone keeps the user's own work, to see it as marbles.
  assert.equal(workingStateAllowed('?pskin=swirl'), true);
});

// One row of a picture from the centre to the right.
function rowFromCentre(picture) {
  const centre = picture.size / 2;
  const values = [];
  for (let x = centre; x < picture.size; x += 1) {
    values.push(texel(picture, x, centre));
  }
  return values;
}

test('round 2: edges are sharp, at most three texels between core and glass', () => {
  // `glass` way A: a white core in light grey glass (the lens magnifies the
  // core, so the glass is sampled well outside it).
  const line = rowFromCentre(dotMarblePictures('glass', 'tint').pattern).map((value) => value[0]);
  const core = line[0];
  const far = line[Math.round(0.75 * 63)];
  // The edge is where the value first falls halfway; the glass's own value
  // is taken three texels past it (the glass itself darkens slowly outward).
  const half = line.findIndex((value) => value < (core + far) / 2);
  const glass = line[half + 3];
  const between = line.slice(half - 4, half + 4)
    .filter((value) => value < core - 0.1 * (core - glass) && value > glass + 0.1 * (core - glass));
  assert.ok(core - glass > 40 && half > 0, `core ${core} glass ${glass} at ${half}`);
  assert.ok(between.length <= 3, `texels in the core's edge: ${between.length}`);
});

test('the highlight is faint and sits at highlightAt toward the upper left', () => {
  for (const color of COLORS) {
    const { light } = dotMarblePictures('swirl', color);
    const { size, discRadius } = light;
    // The opacity-weighted centre of the white texels (the rim shade is
    // black, the glow coloured); the highlight has a flat top.
    let weight = 0;
    let sumX = 0;
    let sumY = 0;
    let most = 0;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const [r, g, b, a] = texel(light, x, y);
        // The upper-left half only: the rim arc lies in the other half.
        if (Math.min(r, g, b) > 200 && x + y < size) {
          weight += a;
          sumX += a * (x + 0.5);
          sumY += a * (y + 0.5);
          most = Math.max(most, a);
        }
      }
    }
    const best = { alpha: most };
    const dx = (sumX / weight - size / 2) / discRadius;
    const dy = (sumY / weight - size / 2) / discRadius;
    assert.ok(Math.abs(Math.hypot(dx, dy) - DOT_MARBLE.highlightAt) < 0.05, `distance ${Math.hypot(dx, dy)}`);
    assert.ok(Math.abs(Math.atan2(dy, dx) + (3 * Math.PI) / 4) < 0.1, `angle ${Math.atan2(dy, dx)}`);
    // The highlight's own share of opacity: with gloss against without (it
    // may lie over the rim shade, which has opacity of its own).
    const plain = dotMarblePictures('swirl', color, DOT_MARBLE_TEXTURE_SIZE, false).light;
    let added = 0;
    for (let index = 3; index < light.rgba.length; index += 4) {
      added = Math.max(added, light.rgba[index] - plain.rgba[index]);
    }
    assert.ok(best.alpha > 0 && added <= Math.ceil(255 * DOT_MARBLE.highlight) + 1, `highlight opacity ${added}`);
  }
});

test('round 2: the cat\'s eye bends into an S, not mirror-symmetric left to right', () => {
  const { pattern } = dotMarblePictures('catseye', 'tint', 64);
  const { size } = pattern;
  let difference = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size / 2; x += 1) {
      difference += Math.abs(texel(pattern, x, y)[0] - texel(pattern, size - 1 - x, y)[0]);
    }
  }
  assert.ok(difference / (size * size * 255) > 0.01, `S asymmetry ${difference}`);
});

test('round 3: pictures are painted at twice the drawn size or more, in steps of about 1.41', async () => {
  const { DOT_MARBLE_TEXTURE_SIZES, dotMarbleTextureSize } = await import('../.test-build/render/dotMarble.js');
  for (let index = 1; index < DOT_MARBLE_TEXTURE_SIZES.length; index += 1) {
    const ratio = DOT_MARBLE_TEXTURE_SIZES[index] / DOT_MARBLE_TEXTURE_SIZES[index - 1];
    assert.ok(ratio > 1.35 && ratio < 1.47, `step ${ratio}`);
  }
  // Every size from a tiny dot to one 256 px across: the mip level one below
  // the picture (half its texels) has 1 to 1.47 texels per drawn pixel.
  for (let pixels = 16; pixels <= 256; pixels += 0.5) {
    const size = dotMarbleTextureSize(pixels);
    const perPixel = size / 2 / pixels;
    assert.ok(perPixel >= 1 && perPixel < 1.47, `${pixels} px -> ${size} texels (${perPixel})`);
  }
  // Beyond 512 texels the picture stops growing.
  assert.equal(dotMarbleTextureSize(1000), 512);
});

test('round 3: ?pgloss=off leaves out the white highlight, nothing else', () => {
  assert.equal(DEFAULT_SETTINGS.particleSkinGloss, 'on');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?pgloss=off').particleSkinGloss, 'off');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?pgloss=dim').particleSkinGloss, 'on');
  for (const color of COLORS) {
    const glossy = dotMarblePictures('swirl', color, 64, true);
    const plain = dotMarblePictures('swirl', color, 64, false);
    assert.deepEqual(plain.pattern, glossy.pattern);
    let white = 0;
    for (let index = 0; index < plain.light.rgba.length; index += 4) {
      const [r, g, b, a] = plain.light.rgba.slice(index, index + 4);
      if (a > 10 && Math.min(r, g, b) > 200) {
        white += 1;
      }
    }
    assert.equal(white, 0, `${color} white texels without gloss`);
  }
});

test('round 3: the gloss adds a soft arc along the lower-right rim, in the same light picture', () => {
  const { light } = dotMarblePictures('swirl', 'tint', 128, true);
  const plain = dotMarblePictures('swirl', 'tint', 128, false).light;
  const at = (picture, rx, ry) => {
    const x = Math.round(64 + rx * light.discRadius);
    const y = Math.round(64 + ry * light.discRadius);
    return picture.rgba[(y * picture.size + x) * 4 + 3];
  };
  const onArc = DOT_MARBLE.rimArcAt * Math.SQRT1_2;
  // Lower right on the arc: brighter with gloss; the middle and the upper
  // right rim: unchanged.
  assert.ok(at(light, onArc, onArc) > at(plain, onArc, onArc) + 20, 'arc at lower right');
  assert.equal(at(light, 0, 0), at(plain, 0, 0));
  assert.equal(at(light, onArc, -onArc), at(plain, onArc, -onArc));
  // Soft, as the Ball's glow: 0.07 radii inside and outside its middle it
  // still adds at least a third of its peak.
  const added = (radius) => {
    const k = radius * Math.SQRT1_2;
    return at(light, k, k) - at(plain, k, k);
  };
  const peak = added(DOT_MARBLE.rimArcAt);
  assert.ok(added(DOT_MARBLE.rimArcAt - 0.07) > peak / 3 && added(DOT_MARBLE.rimArcAt + 0.07) > peak / 3,
    `soft edges: ${added(DOT_MARBLE.rimArcAt - 0.07)} / ${peak} / ${added(DOT_MARBLE.rimArcAt + 0.07)}`);
  // Round 4: the arc is shorter; 60 degrees off the diagonal (round 3 still
  // lit there) it adds almost nothing.
  const side = (angle) => {
    const dx = Math.cos(Math.PI / 4 + angle) * DOT_MARBLE.rimArcAt;
    const dy = Math.sin(Math.PI / 4 + angle) * DOT_MARBLE.rimArcAt;
    return at(light, dx, dy) - at(plain, dx, dy);
  };
  assert.ok(side(Math.PI / 3) <= 2 && side(-Math.PI / 3) <= 2, `arc ends: ${side(Math.PI / 3)} / ${side(-Math.PI / 3)}`);
});

// The brightness of a picture's pattern sampled round a circle of radius
// `at` (disc radii), `count` samples from angle `from`.
function aroundCircle(picture, at, count = 720, from = 0) {
  const centre = picture.size / 2;
  const radius = picture.discRadius * at;
  return Array.from({ length: count }, (_, index) => {
    const angle = from + (index / count) * 2 * Math.PI;
    const [r, g, b] = texel(picture, Math.floor(centre + radius * Math.cos(angle)), Math.floor(centre + radius * Math.sin(angle)));
    return (r + g + b) / 3;
  });
}

// How many separate bright marks lie round the circle.
function marksAround(values) {
  const mid = (Math.max(...values) + Math.min(...values)) / 2;
  let rises = 0;
  for (let index = 0; index < values.length; index += 1) {
    const before = values[(index + values.length - 1) % values.length];
    if (before < mid && values[index] >= mid) {
      rises += 1;
    }
  }
  return rises;
}

test("the dots' strobe: 12 marks outside and 8 inside, distinct at 32 texels and at 128, in both colour ways", () => {
  const [outer, inner] = DOT_MARBLE.strobeRings;
  for (const size of [32, 128]) {
    for (const color of COLORS) {
      const { pattern } = dotMarblePictures('strobe', color, size);
      assert.equal(marksAround(aroundCircle(pattern, (outer.inner + outer.outer) / 2)), 12, `outer ${color} ${size}`);
      assert.equal(marksAround(aroundCircle(pattern, (inner.inner + inner.outer) / 2)), 8, `inner ${color} ${size}`);
    }
  }
});

test("the dots' strobe stands still after a turn of one mark: a ring of n marks looks the same turned by 1/n", () => {
  const { pattern } = dotMarblePictures('strobe', 'tint', 128);
  for (const ring of DOT_MARBLE.strobeRings) {
    const at = (ring.inner + ring.outer) / 2;
    const step = (2 * Math.PI) / ring.marks;
    const still = aroundCircle(pattern, at, 360, 0);
    const turned = aroundCircle(pattern, at, 360, step);
    const half = aroundCircle(pattern, at, 360, step / 2);
    const difference = (a, b) => a.reduce((sum, value, index) => sum + Math.abs(value - b[index]), 0) / a.length;
    assert.ok(difference(still, turned) < 6, `${ring.marks} marks turned by one: ${difference(still, turned)}`);
    assert.ok(difference(still, half) > 60, `${ring.marks} marks turned by half: ${difference(still, half)}`);
  }
});

test("the dots' strobe is a flat disc: way B in greys, and its gloss is only the sheen bar", () => {
  const own = dotMarblePictures('strobe', 'own', 64);
  for (let index = 0; index < own.pattern.rgba.length; index += 4) {
    const [r, g, b, a] = own.pattern.rgba.slice(index, index + 4);
    if (a > 0) {
      assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 6, `grey at ${index / 4}: ${r},${g},${b}`);
    }
  }
  // The disc covers the whole circle: not see-through glass.
  assert.ok(texel(own.pattern, 32, 32)[3] === 255);
  const matt = dotMarblePictures('strobe', 'tint', 64, false);
  const glossy = dotMarblePictures('strobe', 'tint', 64, true);
  assert.deepEqual(matt.pattern, glossy.pattern);
  // Without gloss the light only darkens (black shade).
  for (let index = 0; index < matt.light.rgba.length; index += 4) {
    const [r, g, b, a] = matt.light.rgba.slice(index, index + 4);
    assert.ok(a === 0 || (r === 0 && g === 0 && b === 0), `shade only at ${index / 4}`);
  }
  assert.notDeepEqual(matt.light, glossy.light);
});
