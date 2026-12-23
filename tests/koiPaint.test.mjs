// The koi coats. Spec: `Koi skins for the Fish`.
import test from 'node:test';
import assert from 'node:assert/strict';

import { koiPainter } from '../.test-build/render/koiPaint.js';
import { ballKoiCoat, dealtCoat, DEFAULT_BALL_KOI, DEFAULT_KOI, koiCoats, KOI_COATS, storedKoi, toggleCoat } from '../.test-build/sim/koi.js';
import { BALL_KOI_BASE_TEXELS, ballKoiScale } from '../.test-build/render/ballKoiScale.js';
import { KOI_FISH } from '../.test-build/render/fishBody.js';
import { normalizePresetSettings, presetFromSettings } from '../.test-build/sim/presets.js';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';

const BODY = [];
for (let x = -6; x <= 1; x += 0.1) {
  for (let y = -0.9; y <= 0.9; y += 0.1) {
    BODY.push([x, y]);
  }
}
const isRed = ([r, g, b]) => r > 110 && r > g * 2.2 && r > b * 2.2;
const isOrange = ([r, g, b]) => r > 120 && r > g * 1.5 && r > b * 2;
const isBlack = ([r, g, b]) => Math.max(r, g, b) < 45;
const share = (coat, seed, test_) => {
  const paint = koiPainter(coat, seed);
  return BODY.filter(([x, y]) => test_(paint(x, y))).length / BODY.length;
};

test('a coat and a seed always give the same fish, another seed another one', () => {
  for (const coat of KOI_COATS) {
    const all = (seed) => JSON.stringify(BODY.map(([x, y]) => koiPainter(coat, seed)(x, y)));
    assert.equal(all(3), all(3));
    assert.notEqual(all(3), all(4));
  }
});

test('every colour is a real colour everywhere on the picture', () => {
  for (const coat of KOI_COATS) {
    for (const [x, y] of [...BODY, [-8, 0], [1.4, 0], [-2, 2.4], [1.6, -2.5]]) {
      for (const channel of koiPainter(coat, 1)(x, y)) {
        assert.ok(Number.isFinite(channel) && channel >= 0 && channel <= 275, `${coat} ${x} ${y} ${channel}`);
      }
    }
  }
});

test('each kind has its colours: red on white, black added, none on the wild carp', () => {
  for (let seed = 1; seed <= 8; seed += 1) {
    assert.ok(share('kohaku', seed, isRed) > 0.04);
    assert.ok(share('kohaku', seed, isBlack) < 0.05);
    assert.ok(share('showa', seed, isRed) > 0.04 && share('showa', seed, isBlack) > 0.06);
    assert.equal(share('wild', seed, isRed), 0);
    assert.equal(share('shiro', seed, isRed), 0);
    assert.ok(share('hiutsuri', seed, isOrange) > 0.1 && share('hiutsuri', seed, isBlack) > 0.2);
    assert.ok(share('orange', seed, isOrange) > 0.5);
    for (const plain of ['orange', 'platinum', 'ogon']) {
      assert.ok(share(plain, seed, isBlack) < 0.05, plain);
    }
  }
});

test('ginrin only ever lightens a fish, and lightens some of its scales', () => {
  for (const coat of KOI_COATS) {
    const plain = koiPainter(coat, 2);
    const shining = koiPainter(coat, 2, true);
    let lighter = 0;
    for (const [x, y] of BODY) {
      const a = plain(x, y).reduce((sum, value) => sum + value, 0);
      const b = shining(x, y).reduce((sum, value) => sum + value, 0);
      assert.ok(b >= a - 1e-6, `${coat} ${x} ${y}`);
      lighter += b > a + 30 ? 1 : 0;
    }
    assert.ok(lighter > 0, coat);
  }
});

test('coats are ticked and unticked in a fixed order, and the last one stays', () => {
  assert.deepEqual(toggleCoat(['wild'], 'kohaku'), ['kohaku', 'wild']);
  assert.deepEqual(toggleCoat(['kohaku', 'wild'], 'kohaku'), ['wild']);
  assert.deepEqual(toggleCoat(['wild'], 'wild'), ['wild']);
});

test('each chosen coat is worn by the same number of fish, in every design', () => {
  const chosen = ['kohaku', 'ogon', 'wild'];
  const worn = new Map();
  for (let fish = 0; fish < 36; fish += 1) {
    const { coat, design } = dealtCoat(fish, chosen, 6);
    worn.set(`${coat} ${design}`, (worn.get(`${coat} ${design}`) ?? 0) + 1);
  }
  assert.equal(worn.size, 18);
  assert.ok([...worn.values()].every((count) => count === 2));
});

test('a work keeps the fish skin and its coats; old works are Plain, unknown coats are dropped', () => {
  const saved = presetFromSettings({ ...DEFAULT_SETTINGS, particleFishSkin: 'koi', particleKoi: 'kohaku,wild' });
  const loaded = normalizePresetSettings(saved);
  assert.equal(loaded.particleFishSkin, 'koi');
  assert.equal(loaded.particleKoi, 'kohaku,wild');
  const { particleFishSkin: _a, particleKoi: _b, ...old } = saved;
  assert.equal(normalizePresetSettings(old).particleFishSkin, 'off');
  assert.equal(normalizePresetSettings(old).particleKoi, DEFAULT_KOI);
  const odd = normalizePresetSettings({ ...saved, particleFishSkin: 'shark', particleKoi: 'wild,tuna,kohaku' });
  assert.equal(odd.particleFishSkin, 'off');
  assert.equal(odd.particleKoi, 'kohaku,wild');
  assert.equal(normalizePresetSettings({ ...saved, particleKoi: '' }).particleKoi, DEFAULT_KOI);
  assert.deepEqual(koiCoats(storedKoi([...KOI_COATS].reverse())), [...KOI_COATS]);
});

test('the Ball wears one coat: several or unknown names read as the first known, else Kohaku', () => {
  assert.equal(ballKoiCoat('showa'), 'showa');
  assert.equal(ballKoiCoat('wild,kohaku'), 'kohaku');
  assert.equal(ballKoiCoat('tuna'), DEFAULT_BALL_KOI);
  assert.equal(ballKoiCoat(''), 'kohaku');
});

test('a work keeps the Ball fish skin and its coat; old works are Plain', () => {
  const saved = presetFromSettings({ ...DEFAULT_SETTINGS, ballFishSkin: 'koi', ballKoi: 'karasu' });
  const loaded = normalizePresetSettings(saved);
  assert.equal(loaded.ballFishSkin, 'koi');
  assert.equal(loaded.ballKoi, 'karasu');
  const { ballFishSkin: _a, ballKoi: _b, ...old } = saved;
  assert.equal(normalizePresetSettings(old).ballFishSkin, 'off');
  assert.equal(normalizePresetSettings(old).ballKoi, 'kohaku');
  const odd = normalizePresetSettings({ ...saved, ballFishSkin: 'shark', ballKoi: 'tuna' });
  assert.equal(odd.ballFishSkin, 'off');
  assert.equal(odd.ballKoi, 'kohaku');
  // The dots' choice and the Ball's do not touch each other.
  assert.equal(loaded.particleFishSkin, DEFAULT_SETTINGS.particleFishSkin);
});

test('the Ball koi picture: one texel per screen pixel, from the dots\' size up to 2048 texels wide', () => {
  // The koi form is 10 radii long in a 512-texel picture with 4-texel margins.
  assert.equal(Math.floor((512 - 8) / (KOI_FISH.nose + KOI_FISH.tail)), BALL_KOI_BASE_TEXELS);
  assert.equal(ballKoiScale(10, 1), 1);
  assert.equal(ballKoiScale(52, 2), 2.25);
  assert.ok(ballKoiScale(52, 2) * BALL_KOI_BASE_TEXELS >= 104);
  assert.equal(ballKoiScale(200, 2), 4);
  assert.equal(ballKoiScale(200, 3), 4);
  // A small change of size keeps the picture.
  assert.equal(ballKoiScale(51, 2), ballKoiScale(52, 2));
});
