// Stereo impact sound (spec `Proposed Stereo Impact Sound`): every impact
// carries where it happened across the table, and the audio turns that into a
// left / right place.
import test from 'node:test';
import assert from 'node:assert/strict';

import RAPIER from '@dimforge/rapier2d-compat';

import { impactPan } from '../.test-build/sim/impactPan.js';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';
import {
  DEFAULT_AUDIO_OUTPUT,
  STEREO_WIDTH,
  normalizeAudioOutput,
  speakerGains,
  voicePan,
} from '../.test-build/audio/stereoOutput.js';

await RAPIER.init();

const DT = 1 / 60;
const WIDTH = 360;
const HEIGHT = 800;

test('impactPan maps the left wall, the middle and the right wall to -1, 0, 1', () => {
  assert.equal(impactPan(0, 400), -1);
  assert.equal(impactPan(200, 400), 0);
  assert.equal(impactPan(400, 400), 1);
  assert.equal(impactPan(300, 400), 0.5);
  // Outside the table (a recovered dot) stays at the side; nonsense is centred.
  assert.equal(impactPan(-50, 400), -1);
  assert.equal(impactPan(900, 400), 1);
  assert.equal(impactPan(Number.NaN, 400), 0);
  assert.equal(impactPan(100, 0), 0);
});

test('stereo is the default; mono output is unchanged: full level on both speakers wherever the hit is', () => {
  assert.equal(DEFAULT_AUDIO_OUTPUT, 'stereo');
  for (const pan of [-1, -0.3, 0, 0.7, 1]) {
    assert.deepEqual(speakerGains('mono', pan), { left: 1, right: 1 });
  }
});

test('stereo uses equal power within STEREO_WIDTH and never exceeds the mono level', () => {
  assert.equal(STEREO_WIDTH, 0.8);
  assert.equal(voicePan(1), 0.8);
  assert.equal(voicePan(-1), -0.8);
  assert.equal(voicePan(5), 0.8);
  assert.equal(voicePan(Number.NaN), 0);

  const centre = speakerGains('stereo', 0);
  assert.ok(Math.abs(centre.left - Math.SQRT1_2) < 1e-12);
  assert.ok(Math.abs(centre.right - Math.SQRT1_2) < 1e-12);

  const right = speakerGains('stereo', 1);
  assert.ok(right.right > 0.98 && right.right <= 1, `right ${right.right}`);
  // A wall hit is still faintly in the other ear.
  assert.ok(right.left > 0.1 && right.left < 0.2, `left ${right.left}`);

  for (let pan = -1; pan <= 1; pan += 0.125) {
    const { left, right: r } = speakerGains('stereo', pan);
    assert.ok(Math.abs(left * left + r * r - 1) < 1e-12, `power at ${pan}`);
    assert.ok(left <= 1 && r <= 1);
  }
});

test('normalizeAudioOutput keeps known values and falls back to the default', () => {
  assert.equal(normalizeAudioOutput('stereo'), 'stereo');
  assert.equal(normalizeAudioOutput('mono'), 'mono');
  assert.equal(normalizeAudioOutput(null), 'stereo');
  assert.equal(normalizeAudioOutput('surround'), 'stereo');
});

function world(overrides = {}) {
  return new DotpingPhysicsWorld(RAPIER, WIDTH, HEIGHT, {
    ...DEFAULT_SETTINGS,
    gravityMode: 'none',
    particleCount: 1,
    particleLinearDamping: 0.01,
    controlBallMode: 'touch',
    ...overrides,
  });
}

function wallHits(w, kind, steps = 90) {
  const hits = [];
  for (let step = 0; step < steps; step += 1) {
    hits.push(...w.step(DT).impacts.filter((impact) => impact.kind === kind));
  }
  return hits;
}

const ENGINES = [
  ['Rapier contacts', { collisionMode: 'collision-physical' }],
  ['Rapier overlap', { collisionMode: 'independence-overlapping', overlapEngine: 'rapier' }],
  ['TS overlap', { collisionMode: 'independence-overlapping', overlapEngine: 'js' }],
];

for (const [name, engine] of ENGINES) {
  test(`${name}: a dot hitting the right wall is placed right, the left wall left`, () => {
    for (const [x, vx, sign] of [[WIDTH - 60, 400, 1], [60, -400, -1]]) {
      const w = world(engine);
      w.arrangeParticlesToTargets([{ x, y: HEIGHT / 2, vx, vy: 0 }]);
      const hits = wallHits(w, 'particle-wall', 30);
      assert.ok(hits.length >= 1, `${name}: no wall hit`);
      assert.ok(hits[0].pan * sign > 0.9, `${name}: pan ${hits[0].pan} for vx ${vx}`);
    }
  });

  test(`${name}: a dot hitting the top wall in the middle is centred`, () => {
    const w = world(engine);
    w.arrangeParticlesToTargets([{ x: WIDTH / 2, y: 60, vx: 0, vy: -400 }]);
    const hits = wallHits(w, 'particle-wall', 30);
    assert.ok(hits.length >= 1, `${name}: no wall hit`);
    assert.ok(Math.abs(hits[0].pan) < 0.05, `${name}: pan ${hits[0].pan}`);
  });
}

for (const [name, engine] of [
  ['Rapier contacts', { collisionMode: 'collision-physical' }],
  ['Rapier overlap', { collisionMode: 'independence-overlapping', overlapEngine: 'rapier' }],
  ['TS overlap walk', { collisionMode: 'independence-overlapping', overlapEngine: 'js', overlapBallContact: 'impact' }],
]) {
  test(`${name}: the Ball hitting the right wall is placed right, the left wall left`, () => {
    for (const [vx, sign] of [[500, 1], [-500, -1]]) {
      const w = world({ ...engine, particleCount: 0, controlBallMode: 'persistent', controlBallLinearDamping: 0 });
      w.controlBall.setTranslation({ x: WIDTH / 2, y: HEIGHT / 2 }, true);
      w.controlBall.setLinvel({ x: vx, y: 0 }, true);
      const hits = wallHits(w, 'ball-wall', 40);
      assert.ok(hits.length >= 1, `${name}: no Ball-wall hit`);
      // The Ball's centre, one radius in from the wall (spec: a wall hit is
      // placed at the body's centre).
      const expected = sign * (1 - (2 * DEFAULT_SETTINGS.controlBallRadius) / WIDTH);
      assert.ok(Math.abs(hits[0].pan - expected) < 0.02, `${name}: pan ${hits[0].pan}, expected ${expected}`);
    }
  });
}

test('every impact carries a finite pan within [-1, 1]', () => {
  for (const [, engine] of ENGINES) {
    const w = world({ ...engine, particleCount: 80, controlBallMode: 'persistent' });
    w.applyStart({ formation: 'random', ballSpeed: 600, particleSpeed: 400 });
    for (let step = 0; step < 120; step += 1) {
      for (const impact of w.step(DT).impacts) {
        assert.ok(Number.isFinite(impact.pan) && impact.pan >= -1 && impact.pan <= 1, `${impact.kind} ${impact.pan}`);
      }
    }
  }
});
