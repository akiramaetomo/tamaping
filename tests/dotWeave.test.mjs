// `Weave` for the dots. Spec: `Weave for the dots`.
import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier2d-compat';
import { DOT_WEAVE_MAX_COUNT, DotWeave } from '../.test-build/sim/dotWeave.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';
import { normalizePresetSettings, presetFromSettings } from '../.test-build/sim/presets.js';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { dotMotionDebugLines } from '../.test-build/app/dotMotionDebug.js';

await RAPIER.init();
const DT = 1 / 60;

// Moves the dots by the rule alone; gives the smallest gap between centres.
function fly(dots, { seconds = 3, rate = 5, sight = 1, width = 2000, height = 2000, radius = 6 } = {}) {
  const column = (key) => Float64Array.from(dots, (dot) => dot[key]);
  const [x, y, vx, vy] = ['x', 'y', 'vx', 'vy'].map(column);
  const radii = new Float64Array(dots.length).fill(radius);
  const weave = new DotWeave();
  let gap = Infinity;
  let wall = Infinity;
  for (let step = 0; step < seconds * 60; step += 1) {
    weave.steer(dots.length, x, y, vx, vy, radii, width, height, rate, sight, DT);
    for (let i = 0; i < dots.length; i += 1) {
      x[i] += vx[i] * DT;
      y[i] += vy[i] * DT;
      wall = Math.min(wall, x[i], width - x[i], y[i], height - y[i]);
      for (let j = 0; j < i; j += 1) {
        gap = Math.min(gap, Math.hypot(x[i] - x[j], y[i] - y[j]));
      }
    }
  }
  return { gap, wall, x, y, vx, vy };
}

test('two that come straight at each other, or cross, pass without touching at the same speed', () => {
  const left = { x: 800, y: 1000, vx: 120, vy: 0 };
  for (const other of [
    { x: 1000, y: 1000, vx: -120, vy: 0 },
    { x: 900, y: 900, vx: 0, vy: 120 },
    { x: 950, y: 1003, vx: -120, vy: 0 },
  ]) {
    const { gap, vx, vy } = fly([left, other]);
    assert.ok(gap > 12 && gap < 40, `${JSON.stringify(other)}: ${gap}`);
    for (const i of [0, 1]) {
      assert.ok(Math.abs(Math.hypot(vx[i], vy[i]) - 120) < 1e-6);
    }
  }
});

test('one that stays clear, or is alone, flies straight on', () => {
  const alone = fly([{ x: 500, y: 500, vx: 100, vy: 30 }]);
  assert.ok(Math.abs(alone.vx[0] - 100) < 1e-9 && Math.abs(alone.vy[0] - 30) < 1e-9);
  const clear = fly([{ x: 800, y: 1000, vx: 100, vy: 0 }, { x: 1000, y: 1050, vx: -100, vy: 0 }]);
  assert.equal(clear.vy[0], 0);
});

test('it turns before a wall at both ends of Agility while the turn fits', () => {
  for (const [degrees, speed] of [[30, 20], [600, 300]]) {
    const { wall } = fly([{ x: 200, y: 1000, vx: -speed, vy: speed / 10 }], { seconds: 15, rate: (degrees * Math.PI) / 180 });
    assert.ok(wall > 6, `${degrees}: ${wall}`);
  }
});

const hits = (settings, speed = 120) => {
  const world = new DotpingPhysicsWorld(RAPIER, 390, 760, {
    ...DEFAULT_SETTINGS, controlBallMode: 'touch', gravityMode: 'none', collisionMode: 'collision-physical',
    particleRadius: 6, particleLinearDamping: 0, wallRestitution: 1, contactRestitution: 1, ...settings,
  });
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  world.applyStart({ formation: 'scatter', ballSpeed: 0, particleSpeed: speed, ballPosition: 'center' }, null, random);
  let count = 0;
  for (let step = 0; step < 900; step += 1) {
    count += world.step(DT).impacts.length;
  }
  return count;
};

test('a school of 100 hits far less with Weave; above the limit it does not act', () => {
  const off = hits({ particleCount: 100 });
  const on = hits({ particleCount: 100, particleWeave: true });
  assert.ok(on < off * 0.25, `${on} of ${off}`);
  for (const [particleCount, acts] of [[DOT_WEAVE_MAX_COUNT, true], [DOT_WEAVE_MAX_COUNT + 1, false]]) {
    const world = new DotpingPhysicsWorld(RAPIER, 390, 760, { ...DEFAULT_SETTINGS, particleCount, particleWeave: true });
    world.step(DT);
    assert.equal(world.dotWeave !== null, acts, `${particleCount}`);
  }
});

test('works keep the dots’ Weave; older ones have it off', () => {
  const saved = presetFromSettings({ ...DEFAULT_SETTINGS, particleWeave: true, particleWeaveTurn: 450, particleWeaveSight: 1.5 });
  const read = normalizePresetSettings(saved);
  assert.deepEqual([read.particleWeave, read.particleWeaveTurn, read.particleWeaveSight], [true, 450, 1.5]);
  const { particleWeave: _a, particleWeaveTurn: _b, particleWeaveSight: _c, ...old } = saved;
  const before = normalizePresetSettings(old);
  assert.deepEqual([before.particleWeave, before.particleWeaveTurn, before.particleWeaveSight], [false, 300, 1]);
});

test('the overlay names what steers the dots, and nothing by default', () => {
  assert.deepEqual(dotMotionDebugLines(DEFAULT_SETTINGS), []);
  const on = { ...DEFAULT_SETTINGS, particleCount: 100, particleWeave: true, particleTurnTime: 0.5, particleKeel: 2 };
  assert.deepEqual(dotMotionDebugLines(on), ['dots weave=300deg/s,1.0s turn_time=0.50s keel=2.0/s']);
  assert.deepEqual(dotMotionDebugLines({ ...on, particleCount: 500, particleTurnTime: 0 }), ['dots weave=off(count>300)']);
});

test('the overlay says when Crawler Thread is past the count cap', () => {
  const thread = { ...DEFAULT_SETTINGS, particleShape: 'crawler', particleCrawlerBuild: 'thread', particleCount: 500 };
  assert.ok(dotMotionDebugLines(thread)[0].includes('crawler=thread:'));
  assert.deepEqual(dotMotionDebugLines({ ...thread, particleCount: 501 }), ['dots crawler=off(count>500)']);
});

test('the overlay says how the crawlers are drawn: the GPU for every skin by default', async () => {
  const { setCrawlerDrawing } = await import('../.test-build/render/larvaPaint.js');
  const larva = { ...DEFAULT_SETTINGS, particleShape: 'crawler', particleCrawlerSkin: 'larva', particleCount: 100 };
  const snake = { ...larva, particleCrawlerSkin: 'snake' };
  const plain = { ...larva, particleCrawlerSkin: 'plain' };
  for (const skin of ['plain', 'larva', 'caterpillar', 'snake', 'parasite']) {
    assert.ok(dotMotionDebugLines({ ...larva, particleCrawlerSkin: skin })[0].includes(' draw=gl '), skin);
  }
  // `Plain` below `Rim %` 100: the GPU cuts each ring's inside out; the
  // species skins have no rim.
  assert.ok(dotMotionDebugLines({ ...plain, particleRimWidth: 99 })[0].includes(' draw=gl:cut '));
  assert.ok(dotMotionDebugLines({ ...plain, particleRimWidth: 100 })[0].includes(' draw=gl '));
  assert.ok(dotMotionDebugLines({ ...larva, particleRimWidth: 25 })[0].includes(' draw=gl '));
  setCrawlerDrawing('shared');
  try {
    assert.ok(dotMotionDebugLines(larva)[0].includes(' draw=shared '));
    assert.ok(dotMotionDebugLines(snake)[0].includes(' draw=shared '));
    assert.ok(dotMotionDebugLines(plain)[0].includes(' draw=shared '));
  } finally {
    setCrawlerDrawing('gl');
  }
});
