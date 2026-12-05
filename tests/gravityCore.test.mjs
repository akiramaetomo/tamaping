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
  gravityAsVelocity,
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
  assert.equal(url.gravityContact, 'auto');
  assert.equal(url.gravityCore, false);
  assert.equal(url.gravityCoreRadius, 94);
});

test('the shape and application in use', () => {
  const base = { gravityContact: 'auto', gravityCore: false, gravityApply: 'auto' };
  assert.equal(gravityShape(base), 'fade');
  assert.equal(gravityShape({ ...base, gravityCore: true }), 'core');
  assert.equal(gravityShape({ ...base, gravityCore: true, gravityContact: 'full' }), 'full');
  assert.equal(gravityAsVelocity(base), true);
  assert.equal(gravityAsVelocity({ ...base, gravityApply: 'force' }), true);
  assert.equal(gravityAsVelocity({ ...base, gravityCore: true }), true);
  assert.equal(gravityAsVelocity({ ...base, gravityCore: true, gravityApply: 'force' }), false);
  assert.equal(gravityAsVelocity({ ...base, gravityContact: 'full' }), false);
  assert.equal(gravityAsVelocity({ ...base, gravityContact: 'full', gravityApply: 'velocity' }), true);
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

for (const gravityApply of ['auto', 'force']) {
  test(`with the core, a spinning Ball turns a dot resting on it (?gapply=${gravityApply})`, () => {
    const world = restingDot({ gravityApply });
    for (let i = 0; i < 60; i += 1) {
      world.controlBall.setAngvel(6, true);
      world.step(DT);
    }
    assert.ok(world.particles[0].angvel() < -1, `${world.particles[0].angvel()}`);
  });
}

for (const collisionMode of ['collision-physical', 'independence-overlapping']) {
  test(`with the core given as a force, a dot resting on the Ball stays still and silent (${collisionMode})`, () => {
    const world = restingDot({ collisionMode, gravityApply: 'force', gravityStrength: 2.5, contactRestitution: 0.87 });
    // A lively dot (restitution 0.87) bounces for about a second before it
    // settles, under full as under the core.
    for (let i = 0; i < 120; i += 1) {
      world.step(DT);
    }
    let hits = 0;
    for (let i = 0; i < 60; i += 1) {
      const { impacts } = world.step(DT);
      hits += impacts.filter((impact) => impact.kind === 'ball-particle').length;
    }
    assert.equal(hits, 0);
  });
}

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
  assert.ok(lines('full').includes('gravity_contact=full'));
  assert.ok(!lines('full').some((line) => line.startsWith('gravity_core')));
});

// How the pull is given: the core, like the fade, gives a velocity change
// for every dot with a cap on the whole speed (`auto`); `?gapply=force`
// gives touching dots a force instead, and `?gapply=velocity` gives `full`
// the velocity change. Spec: `Proposed Gravity Core`, `Measured: shape,
// application and cap swapped one at a time`.

test('?gapply= is read from the URL; auto is the default', () => {
  assert.equal(DEFAULT_SETTINGS.gravityApply, 'auto');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?gc=full&gapply=velocity').gravityApply, 'velocity');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?gapply=force').gravityApply, 'force');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?gapply=push').gravityApply, 'auto');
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

test('a crowd packed by the core jitters and sounds as with the fade; given as a force it rests', () => {
  const fade = crowdHits(packedCrowd({}));
  const coreForce = crowdHits(packedCrowd({ gravityCore: true, gravityApply: 'force' }));
  const coreVelocity = crowdHits(packedCrowd({ gravityCore: true }));
  assert.ok(coreForce < 20, `the core as a force rests silently: ${coreForce}`);
  assert.ok(coreVelocity > 200, `given as a velocity, it sounds: ${coreVelocity}`);
  assert.ok(fade > 200, `as the default does: ${fade}`);
});

test('?gapply= leaves the fade unchanged; a stored Core radius does nothing while the core is off', () => {
  const positions = (over) => {
    const world = packedCrowd({ ...over });
    for (let i = 0; i < 90; i += 1) {
      world.step(DT);
    }
    return world.particles.map((particle) => particle.translation());
  };
  assert.deepEqual(positions({ gravityApply: 'velocity' }), positions({}));
  assert.deepEqual(positions({ gravityApply: 'force' }), positions({}));
  assert.deepEqual(positions({ gravityCoreRadius: 200 }), positions({}));
});

test('the overlay names ?gapply= only where it changes something', async () => {
  const { createPhysicsDebugLines } = await import('../.test-build/app/debugPanel.js');
  const lines = (gravityContact, gravityApply) => createPhysicsDebugLines({
    profile: 'physics',
    deltaSeconds: 1 / 60,
    collisionMode: 'collision-physical',
    gravityMode: 'gravity',
    gravityContact,
    gravityCore: 200,
    gravityApply,
    particleCount: 1,
    particleDiagnostics: {
      total: 1, visible: 1, outOfBounds: 0, nonFinite: 0, maxSpeed: 0, maxOutOfBoundsDistance: 0, recoveredLastStep: 0,
    },
    fixedStepsLastFrame: 1,
    averageStepMs: 0,
    lastStepMetrics: { durationMs: 0, lengthUnit: 10, colliderCount: 5 },
  });
  assert.ok(lines('full', 'velocity').includes('gravity_apply=velocity'));
  assert.ok(lines('core', 'force').includes('gravity_apply=force'));
  assert.ok(!lines('core', 'auto').some((line) => line.startsWith('gravity_apply')));
  assert.ok(!lines('core', 'velocity').some((line) => line.startsWith('gravity_apply')));
  assert.ok(!lines('full', 'auto').some((line) => line.startsWith('gravity_apply')));
  assert.ok(!lines('fade', 'velocity').some((line) => line.startsWith('gravity_apply')));
  assert.ok(!lines('fade', 'force').some((line) => line.startsWith('gravity_apply')));
});
