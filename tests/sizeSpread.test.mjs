import test from 'node:test';
import assert from 'node:assert/strict';

import RAPIER from '@dimforge/rapier2d-compat';

import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { normalizePresetSettings } from '../.test-build/sim/presets.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';
import {
  formatSizeSpread,
  massScale,
  meanAreaFactor,
  sizeDraw,
  spreadRadii,
  spreadRadius,
} from '../.test-build/sim/sizeSpread.js';
import { estimateParticleLoad } from '../.test-build/app/particleLoad.js';

await RAPIER.init();

// `Size spread` (Particles card, 2026-12-11): each dot its own size around
// `Size`, one density, so a bigger dot is heavier.

const DT = 1 / 60;

test('spread 0 gives every dot Size exactly', () => {
  for (const draw of [-1, -0.3, 0, 0.7, 1]) {
    assert.equal(spreadRadius(8, 0, draw), 8);
  }
  assert.ok(spreadRadii(50, 8, 0, 123).every((radius) => radius === 8));
});

test('spread 1 reaches half to double Size, even on a log scale around Size', () => {
  const radii = [...spreadRadii(4000, 10, 1, 42)];
  assert.ok(radii.every((radius) => radius >= 5 - 1e-9 && radius <= 20 + 1e-9));
  assert.ok(Math.min(...radii) < 5.1 && Math.max(...radii) > 19.6);
  // As many dots below Size as above it: Size is the middle dot.
  const below = radii.filter((radius) => radius < 10).length;
  assert.ok(Math.abs(below / radii.length - 0.5) < 0.03, `below ${below}`);
  // As many between half and 0.71 Size as between 1.41 and double.
  const small = radii.filter((radius) => radius < 10 / Math.SQRT2).length;
  const large = radii.filter((radius) => radius > 10 * Math.SQRT2).length;
  assert.ok(Math.abs(small - large) / radii.length < 0.03, `${small} ${large}`);
});

test('a dot keeps its draw when Count or the spread changes', () => {
  const few = spreadRadii(10, 8, 0.5, 9);
  const many = spreadRadii(30, 8, 0.5, 9);
  assert.deepEqual([...many.slice(0, 10)], [...few]);
  // Sliding the spread scales each dot's own draw: bigger stays bigger.
  for (let id = 0; id < 30; id += 1) {
    const u = sizeDraw(9, id);
    assert.ok(u >= -1 && u <= 1);
    const half = spreadRadius(8, 0.5, u);
    const full = spreadRadius(8, 1, u);
    assert.equal(Math.sign(full - 8), Math.sign(half - 8));
  }
  // Another draw differs.
  assert.notDeepEqual([...spreadRadii(10, 8, 0.5, 10)], [...few]);
});

test('a dot keeps the range Size keeps (2 to 100)', () => {
  assert.equal(spreadRadius(2, 1, -1), 2);
  assert.equal(spreadRadius(100, 1, 1), 100);
});

test('one density: mass goes with the area; the mean area grows about 35 % at the end', () => {
  assert.equal(massScale(16, 8), 4);
  assert.equal(massScale(4, 8), 0.25);
  assert.equal(meanAreaFactor(0), 1);
  assert.ok(Math.abs(meanAreaFactor(1) - 1.3525) < 0.001);
  const radii = spreadRadii(20000, 10, 1, 5);
  let area = 0;
  for (const radius of radii) {
    area += radius * radius;
  }
  assert.ok(Math.abs(area / radii.length / 100 - meanAreaFactor(1)) < 0.02);
});

test('the value text gives the largest dot as a factor of Size', () => {
  assert.equal(formatSizeSpread(0), '×1.00');
  assert.equal(formatSizeSpread(0.5), '×1.41');
  assert.equal(formatSizeSpread(1), '×2.00');
});

test('presets store the spread; older presets load 0', () => {
  assert.equal(DEFAULT_SETTINGS.particleSizeSpread, 0);
  assert.equal(normalizePresetSettings({}).particleSizeSpread, 0);
  assert.equal(normalizePresetSettings({ particleSizeSpread: 0.4 }).particleSizeSpread, 0.4);
  assert.equal(normalizePresetSettings({ particleSizeSpread: 3 }).particleSizeSpread, 1);
});

test('the load indicator counts the dots\' real area', () => {
  const base = { width: 1000, height: 1000, particleCount: 1000, particleRadius: 10 };
  const plain = estimateParticleLoad(base);
  const spread = estimateParticleLoad({ ...base, areaFactor: meanAreaFactor(1) });
  assert.ok(Math.abs(spread.fillRatio / plain.fillRatio - meanAreaFactor(1)) < 1e-9);
});

function settingsFor(over = {}) {
  return {
    ...DEFAULT_SETTINGS,
    particleCount: 40,
    particleRadius: 10,
    particleMass: 2,
    particleSizeSpread: 1,
    ...over,
  };
}

function worldWith(over = {}, seed = 7) {
  const world = new DotpingPhysicsWorld(RAPIER, 800, 600, settingsFor(over));
  world.fixSizeSeed(seed);
  return world;
}

test('Physical: each dot is a Rapier body of its own radius and mass, one density', () => {
  const world = worldWith({ collisionMode: 'collision-physical' });
  const expected = spreadRadii(40, 10, 1, 7);
  const snapshot = world.snapshot();
  snapshot.particles.forEach((dot, id) => assert.equal(dot.radius, expected[id]));
  assert.equal(snapshot.particleRadiusMax, Math.max(...expected));
  world.particles.forEach((body, index) => {
    const id = world.ids[index];
    const collider = world.particleColliders[index];
    assert.ok(Math.abs(collider.radius() - expected[id]) < 1e-4);
    const mass = 2 * (expected[id] / 10) ** 2;
    assert.ok(Math.abs(body.mass() - mass) / mass < 1e-4, `${body.mass()} ${mass}`);
  });
});

test('Overlap: the TS engine holds each dot\'s own radius and mass', () => {
  const world = worldWith({ collisionMode: 'independence-overlapping' });
  const expected = spreadRadii(40, 10, 1, 7);
  const store = world.overlap;
  assert.ok(store);
  for (let index = 0; index < store.count; index += 1) {
    const id = world.ids[index];
    assert.equal(store.radius[index], expected[id]);
    assert.ok(Math.abs(store.invMassScale[index] - (10 / expected[id]) ** 2) < 1e-12);
  }
  // A dot pressed into a wall comes back to its own radius from it.
  for (let index = 0; index < store.count; index += 1) {
    store.x[index] = -5;
    store.vx[index] = -100;
  }
  for (let step = 0; step < 3; step += 1) {
    world.step(DT);
  }
  for (let index = 0; index < store.count; index += 1) {
    assert.ok(store.x[index] >= store.radius[index] - 1e-6, `${store.x[index]} ${store.radius[index]}`);
  }
});

test('spread 0 gives the same world as a setting without the key', () => {
  const run = (over) => {
    const settings = { ...settingsFor({ particleSizeSpread: 0, collisionMode: 'independence-overlapping' }), ...over };
    if (over.drop) {
      delete settings.particleSizeSpread;
      delete settings.drop;
    }
    const world = new DotpingPhysicsWorld(RAPIER, 800, 600, settings);
    const store = world.overlap;
    for (let index = 0; index < store.count; index += 1) {
      store.set(index, 30 + index * 18, 300, index % 2 ? 200 : -200, 50);
    }
    world.controlBall.setTranslation({ x: 400, y: 300 }, true);
    world.controlBall.setLinvel({ x: 300, y: 0 }, true);
    for (let step = 0; step < 120; step += 1) {
      world.step(DT);
    }
    return world.snapshot().particles.map((dot) => [dot.x, dot.y, dot.vx, dot.vy]);
  };
  assert.deepEqual(run({}), run({ drop: true }));
});

test('the Ball moves a small dot more than a big one (Overlap, impact walk)', () => {
  const hit = (radius) => {
    const world = new DotpingPhysicsWorld(RAPIER, 800, 600, settingsFor({
      collisionMode: 'independence-overlapping',
      particleCount: 1,
      particleSizeSpread: 0,
      particleRadius: 10,
      // A Ball between the two dots' masses (0.5 and 8), so mass matters.
      controlBallMass: 4,
    }));
    // One dot of the given size, by hand: the store's own size and mass.
    const store = world.overlap;
    store.setSizes([radius], 10);
    store.set(0, 400 + 40 + radius + 5, 300, 0, 0);
    world.controlBall.setTranslation({ x: 400, y: 300 }, true);
    world.controlBall.setLinvel({ x: 600, y: 0 }, true);
    for (let step = 0; step < 6; step += 1) {
      world.step(DT);
    }
    return store.vx[0];
  };
  const small = hit(5);
  const big = hit(20);
  assert.ok(small > 0 && big > 0, `${small} ${big}`);
  assert.ok(small > big * 1.5, `small ${small} big ${big}`);
});

test('Gravity reaction takes back each dot\'s own momentum', () => {
  const world = worldWith({
    collisionMode: 'independence-overlapping',
    gravityMode: 'gravity',
    gravityStrength: 1,
    gravityReaction: true,
    particleLinearDamping: 0,
    controlBallLinearDamping: 0,
    controlBallMass: 50,
  });
  const store = world.overlap;
  // Dots far from the Ball and still, the Ball still: no contact this step.
  for (let index = 0; index < store.count; index += 1) {
    store.set(index, 40 + (index % 20) * 36, index < 20 ? 60 : 540, 0, 0);
  }
  world.controlBall.setTranslation({ x: 400, y: 300 }, true);
  world.controlBall.setLinvel({ x: 0, y: 0 }, true);
  world.step(DT);
  const ball = world.controlBall.linvel();
  let px = ball.x * 50;
  let py = ball.y * 50;
  let moved = 0;
  for (let index = 0; index < store.count; index += 1) {
    const mass = 2 / store.invMassScale[index];
    px += store.vx[index] * mass;
    py += store.vy[index] * mass;
    moved += Math.hypot(store.vx[index], store.vy[index]) * mass;
  }
  assert.ok(moved > 0);
  // The Ball's momentum is the dots' back (f32 in Rapier: a small rest).
  assert.ok(Math.abs(px) / moved < 1e-5 && Math.abs(py) / moved < 1e-5, `${px} ${py} of ${moved}`);
});

test('a new draw changes the sizes; a fixed seed keeps them', () => {
  const world = worldWith({ collisionMode: 'collision-physical' }, 11);
  const first = world.snapshot().particles.map((dot) => dot.radius);
  world.drawSizesAnew();
  assert.deepEqual(world.snapshot().particles.map((dot) => dot.radius), first);
  world.fixSizeSeed(null);
  world.drawSizesAnew();
  assert.notDeepEqual(world.snapshot().particles.map((dot) => dot.radius), first);
});
