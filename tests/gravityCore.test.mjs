import test from 'node:test';
import assert from 'node:assert/strict';

import RAPIER from '@dimforge/rapier2d-compat';

import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { settingsFromUrl } from '../.test-build/app/urlSettings.js';
import { normalizePresetSettings } from '../.test-build/sim/presets.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';
import {
  CONTROL_GRAVITY_MAX_ACCEL,
  CONTROL_GRAVITY_STRENGTH,
  GRAVITY_CORE_RADIUS_DEFAULT,
  GRAVITY_CORE_STABLE_RADIUS,
  coreGravityAcceleration,
  gravityCoreRadius,
  gravityShape,
} from '../.test-build/sim/gravityCore.js';

await RAPIER.init();

// `Gravity core` (Mode card, 2026-12-02; the trial `?gc=core` of
// 2026-12-01): the Ball pulls as a uniform sphere, the Gravity core, whose
// radius is the Ball's, but at least the `Core radius`. One formula inside
// and outside. Spec: `Proposed Gravity Core`, `Proposed: the Gravity model
// as preset settings`.

const DT = 1 / 60;
const K = CONTROL_GRAVITY_STRENGTH;

test('Gravity core is off by default and in presets that lack it; the URL trials are gone', () => {
  assert.equal(DEFAULT_SETTINGS.gravityCore, false);
  assert.equal(DEFAULT_SETTINGS.gravityCoreRadius, GRAVITY_CORE_RADIUS_DEFAULT);
  assert.equal(GRAVITY_CORE_RADIUS_DEFAULT, 94);
  const missing = normalizePresetSettings({});
  assert.equal(missing.gravityCore, false);
  assert.equal(missing.gravityCoreRadius, 94);
  const stored = normalizePresetSettings({ gravityCore: true, gravityCoreRadius: 200 });
  assert.equal(stored.gravityCore, true);
  assert.equal(stored.gravityCoreRadius, 200);
  assert.equal(normalizePresetSettings({ gravityCoreRadius: 3 }).gravityCoreRadius, 10);
  assert.equal(normalizePresetSettings({ gravityCoreRadius: 1000 }).gravityCoreRadius, 400);
  assert.equal(normalizePresetSettings({ gravityCore: 'on' }).gravityCore, false);
  // `?gc=core` and `?gcore=` no longer exist: the card does what they did.
  const url = settingsFromUrl(DEFAULT_SETTINGS, '?gc=core&gcore=200');
  assert.equal(url.gravityCore, false);
  assert.equal(url.gravityCoreRadius, 94);
});

test('the shape in use comes from the Mode card only', () => {
  assert.equal(gravityShape({ gravityCore: false }), 'fade');
  assert.equal(gravityShape({ gravityCore: true }), 'core');
});

// `?gc=full` (Gravity in full down to contact) and `?gapply=` (the pull as a
// force for touching dots) were comparison trials; removed on 2026-12-07
// (structure audit G2). Their URLs now change nothing.
test('?gc=full and ?gapply= are gone: the URL leaves the settings as they were', () => {
  for (const query of ['?gc=full', '?gapply=force', '?gc=full&gapply=velocity', '?gravityContact=full&gravityApply=force']) {
    assert.deepEqual(settingsFromUrl(DEFAULT_SETTINGS, query), settingsFromUrl(DEFAULT_SETTINGS, ''), query);
  }
});

test('the core law: exact inverse square outside, a spring inside, 0 at the centre', () => {
  const core = 100;
  for (const r of [100, 150, 400]) {
    assert.ok(Math.abs(coreGravityAcceleration(r, core, 2) - (2 * K) / (r * r)) < 1e-9);
  }
  for (const r of [10, 50, 99]) {
    assert.ok(Math.abs(coreGravityAcceleration(r, core, 2) - (2 * K * r) / core ** 3) < 1e-9);
  }
  assert.equal(coreGravityAcceleration(0, core, 2), 0);
  // Continuous at the core's surface.
  const below = coreGravityAcceleration(core - 1e-6, core, 1);
  const above = coreGravityAcceleration(core + 1e-6, core, 1);
  assert.ok(Math.abs(below - above) < 1e-3);
});

test('a core of 94.3 px pulls at most the old cap; the core is never smaller than the Ball', () => {
  assert.ok(Math.abs(GRAVITY_CORE_STABLE_RADIUS - 94.28) < 0.01);
  const peak = coreGravityAcceleration(GRAVITY_CORE_STABLE_RADIUS, GRAVITY_CORE_STABLE_RADIUS, 1);
  assert.ok(Math.abs(peak - CONTROL_GRAVITY_MAX_ACCEL) < 1e-6);
  assert.equal(gravityCoreRadius(52, 94), 94);
  assert.equal(gravityCoreRadius(150, 94), 150);
});

function freeDotWorld(controlBallRadius, distance, over = {}) {
  const settings = {
    ...DEFAULT_SETTINGS,
    gravityCore: true,
    gravityCoreRadius: GRAVITY_CORE_STABLE_RADIUS,
    collisionMode: 'collision-physical',
    gravityMode: 'gravity',
    gravityStrength: 1,
    particleCount: 1,
    particleRadius: 8,
    particleMass: 1,
    particleLinearDamping: 0,
    controlBallRadius,
    ...over,
  };
  const world = new DotpingPhysicsWorld(RAPIER, 1200, 1200, settings);
  world.controlBall.setTranslation({ x: 600, y: 600 }, true);
  world.setPointer(true, 600, 600);
  world.particles[0].setTranslation({ x: 600 + distance, y: 600 }, true);
  world.particles[0].setLinvel({ x: 0, y: 0 }, true);
  return world;
}

for (const collisionMode of ['collision-physical', 'independence-overlapping']) {
  test(`outside the Ball, the pull does not depend on the Ball's radius (${collisionMode})`, () => {
    const pullAt = (radius, distance) => {
      const world = freeDotWorld(radius, distance, { collisionMode });
      world.step(DT);
      return -world.particles[0].linvel().x / DT;
    };
    // Both Balls are smaller than the Core radius: the same 94.3 px core.
    const small = pullAt(20, 70);
    const larger = pullAt(52, 70);
    assert.ok(Math.abs(small - larger) / larger < 0.01, `${small} vs ${larger}`);
    // Inside the core the pull follows the spring: K r / R³.
    const expected = (K * 70) / GRAVITY_CORE_STABLE_RADIUS ** 3;
    assert.ok(Math.abs(larger - expected) / expected < 0.02, `${larger} vs ${expected}`);
    // Beyond the core it is the exact inverse square.
    const far = pullAt(52, 300);
    assert.ok(Math.abs(far - K / (300 * 300)) / (K / (300 * 300)) < 0.02, `${far}`);
  });
}

function restingDot(over = {}) {
  const W = 600;
  const R = 60;
  const r = 12;
  const settings = {
    ...DEFAULT_SETTINGS,
    gravityCore: true,
    gravityCoreRadius: GRAVITY_CORE_STABLE_RADIUS,
    // The step split's time cap follows the machine's speed; keep a busy
    // test run from changing the result (see docs/troubleshooting.md).
    physicalTargetFps: 1,
    collisionMode: 'collision-physical',
    gravityMode: 'gravity',
    gravityStrength: 1,
    particleCount: 1,
    particleRadius: r,
    particleMass: 1,
    particleFriction: 1,
    particleLinearDamping: 0,
    controlBallRadius: R,
    controlBallMass: 100,
    controlBallFriction: 1,
    controlBallLinearDamping: 0,
    contactRestitution: 0.5,
    ...over,
  };
  const world = new DotpingPhysicsWorld(RAPIER, W, W, settings);
  world.controlBall.setTranslation({ x: W / 2, y: W / 2 }, true);
  world.controlBall.setLinvel({ x: 0, y: 0 }, true);
  world.particles[0].setTranslation({ x: W / 2 + R + r, y: W / 2 }, true);
  world.particles[0].setLinvel({ x: 0, y: 0 }, true);
  return world;
}

test('with the core, a spinning Ball turns a dot resting on it', () => {
  const world = restingDot({});
  for (let i = 0; i < 60; i += 1) {
    world.controlBall.setAngvel(6, true);
    world.step(DT);
  }
  assert.ok(world.particles[0].angvel() < -1, `${world.particles[0].angvel()}`);
});

test('the overlay names the Gravity core and its radius', async () => {
  const { createPhysicsDebugLines } = await import('../.test-build/app/debugPanel.js');
  const lines = (gravityContact) => createPhysicsDebugLines({
    profile: 'physics',
    deltaSeconds: 1 / 60,
    collisionMode: 'collision-physical',
    gravityMode: 'gravity',
    gravityContact,
    gravityCore: 94.28,
    particleCount: 1,
    particleDiagnostics: {
      total: 1, visible: 1, outOfBounds: 0, nonFinite: 0, maxSpeed: 0, maxOutOfBoundsDistance: 0, recoveredLastStep: 0,
    },
    fixedStepsLastFrame: 1,
    averageStepMs: 0,
    lastStepMetrics: { durationMs: 0, lengthUnit: 10, colliderCount: 5 },
  });
  assert.ok(lines('core').includes('gravity_contact=core'));
  assert.ok(lines('core').includes('gravity_core=94'));
  assert.ok(!lines('fade').some((line) => line.startsWith('gravity_co')));
});

function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

// A packed crowd on a tiny Ball at Gravity 100, the Ball held still.
function packedCrowd(over) {
  const random = Math.random;
  Math.random = seeded(5);
  try {
    const settings = {
      ...DEFAULT_SETTINGS,
      physicalTargetFps: 1,
      collisionMode: 'collision-physical',
      gravityMode: 'gravity',
      gravityStrength: 100,
      particleCount: 40,
      particleRadius: 20,
      particleMass: 0.15,
      particleFriction: 0,
      particleLinearDamping: 0.03,
      contactRestitution: 0,
      controlBallRadius: 2,
      controlBallMass: 1000,
      controlBallFriction: 0,
      controlBallLinearDamping: 100,
      ...over,
    };
    const world = new DotpingPhysicsWorld(RAPIER, 700, 400, settings);
    world.controlBall.setTranslation({ x: 350, y: 200 }, true);
    world.setPointer(true, 350, 200);
    return world;
  } finally {
    Math.random = random;
  }
}

function crowdHits(world) {
  for (let i = 0; i < 120; i += 1) {
    world.step(DT);
  }
  let hits = 0;
  for (let i = 0; i < 60; i += 1) {
    hits += world.step(DT).impacts.filter((impact) => impact.kind === 'particle-particle').length;
  }
  return hits;
}

// The pull is a velocity change for every dot, so a crowd packed on the Ball
// meets it as a small collision every step and sounds (the force path that
// let it rest silently, `?gapply=force`, was removed on 2026-12-07).
test('a crowd packed by the core jitters and sounds as with the fade', () => {
  const fade = crowdHits(packedCrowd({}));
  const coreVelocity = crowdHits(packedCrowd({ gravityCore: true }));
  assert.ok(coreVelocity > 200, `given as a velocity, it sounds: ${coreVelocity}`);
  assert.ok(fade > 200, `as the default does: ${fade}`);
});

test('a stored Core radius does nothing while the core is off', () => {
  const positions = (over) => {
    const world = packedCrowd({ ...over });
    for (let i = 0; i < 90; i += 1) {
      world.step(DT);
    }
    return world.particles.map((particle) => particle.translation());
  };
  assert.deepEqual(positions({ gravityCoreRadius: 200 }), positions({}));
});
