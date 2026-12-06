import test from 'node:test';
import assert from 'node:assert/strict';

import RAPIER from '@dimforge/rapier2d-compat';

import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { normalizePresetSettings } from '../.test-build/sim/presets.js';
import { DotpingPhysicsWorld, pullWithinCap } from '../.test-build/sim/physicsWorld.js';
import { GRAVITY_CORE_STABLE_RADIUS } from '../.test-build/sim/gravityCore.js';

await RAPIER.init();

// `Gravity reaction` (Mode card, 2026-12-01) and the speed cap it uses.
// Until 2026-12-07 these tests used the trial `?gc=full` (Gravity in full
// down to contact), removed with the structure audit's G2; the Mode card's
// `Gravity core` also pulls a touching dot in full, so it stands in.

const DT = 1 / 60;
const W = 600;
const H = 600;
const R = 60;
const r = 12;

// One dot resting on a released Ball in the middle of the field, under the core.
function restingDot(over = {}) {
  const settings = {
    ...DEFAULT_SETTINGS,
    gravityCore: true,
    gravityCoreRadius: GRAVITY_CORE_STABLE_RADIUS,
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
  const world = new DotpingPhysicsWorld(RAPIER, W, H, settings);
  world.controlBall.setTranslation({ x: W / 2, y: H / 2 }, true);
  world.controlBall.setLinvel({ x: 0, y: 0 }, true);
  world.particles[0].setTranslation({ x: W / 2 + R + r, y: H / 2 }, true);
  world.particles[0].setLinvel({ x: 0, y: 0 }, true);
  return world;
}

test('the speed cap acts only along the pull, never across it', () => {
  // Moving across the pull at 1000 px/s, pulled down hard: the sideways speed
  // stays, the speed toward the centre stops at the cap.
  const next = pullWithinCap({ x: 1000, y: 0 }, 0, 300000, DT, 2400);
  assert.equal(next.x, 1000);
  assert.ok(Math.abs(next.y - 2400) < 1e-9);
  // Already at the cap toward the centre: nothing more is added.
  assert.deepEqual(pullWithinCap({ x: 0, y: 2400 }, 0, 300000, DT, 2400), { x: 0, y: 2400 });
});

// Each dot pulls a released Ball back as hard as the Ball's Gravity pulls it
// (Newton's third law). One-way, a dot resting on a released Ball pushes it
// away for ever (`19. Pong Kira Music`).
test('Gravity reaction is off by default and in presets that lack it', () => {
  assert.equal(DEFAULT_SETTINGS.gravityReaction, false);
  assert.equal(normalizePresetSettings({}).gravityReaction, false);
  assert.equal(normalizePresetSettings({ gravityReaction: true }).gravityReaction, true);
  assert.equal(normalizePresetSettings({ gravityReaction: 'on' }).gravityReaction, false);
});

for (const collisionMode of ['collision-physical', 'independence-overlapping']) {
  test(`a dot resting on a released Ball pushes it away one-way, not with the reaction (${collisionMode})`, () => {
    const drift = (gravityReaction) => {
      const world = restingDot({
        collisionMode,
        gravityReaction,
        gravityStrength: 1.85,
        particleMass: 0.15,
        controlBallMass: 200,
        contactRestitution: 0.64,
        particleFriction: 0.15,
        controlBallFriction: 0.15,
      });
      for (let i = 0; i < 60; i += 1) {
        world.setPointer(true, W / 2, H / 2);
        world.step(DT);
      }
      world.setPointer(false, W / 2, H / 2);
      const start = { ...world.controlBall.translation() };
      for (let i = 0; i < 180; i += 1) {
        world.step(DT);
      }
      const end = world.controlBall.translation();
      return Math.hypot(end.x - start.x, end.y - start.y);
    };
    assert.ok(drift(false) > 5, `one-way: ${drift(false)} px`);
    assert.ok(drift(true) < 1, `with the reaction: ${drift(true)} px`);
  });
}
