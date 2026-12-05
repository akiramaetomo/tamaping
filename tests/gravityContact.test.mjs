import test from 'node:test';
import assert from 'node:assert/strict';

import RAPIER from '@dimforge/rapier2d-compat';

import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { settingsFromUrl } from '../.test-build/app/urlSettings.js';
import { normalizePresetSettings } from '../.test-build/sim/presets.js';
import { DotpingPhysicsWorld, pullWithinCap } from '../.test-build/sim/physicsWorld.js';

await RAPIER.init();

// Trial `?gc=full` (2026-11-29): Ball Gravity acts in full down to contact.
// The default is still the fade to 0 at the Ball's surface; the Gravity model
// is being reconsidered on its own branch (user, 2026-12-01). The tests below
// pin `full` where they test it.

const DT = 1 / 60;
const W = 600;
const H = 600;
const R = 60;
const r = 12;

// One dot resting on a released Ball in the middle of the field.
function restingDot(over = {}) {
  const settings = {
    ...DEFAULT_SETTINGS,
    gravityContact: 'full',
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

function radialSpeed(world) {
  const c = world.controlBall.translation();
  const p = world.particles[0].translation();
  const v = world.particles[0].linvel();
  const d = Math.hypot(p.x - c.x, p.y - c.y);
  return ((p.x - c.x) * (v.x - world.controlBall.linvel().x) + (p.y - c.y) * (v.y - world.controlBall.linvel().y)) / d;
}

test('?gc=full turns on Gravity down to contact; the fade is the default', () => {
  assert.equal(DEFAULT_SETTINGS.gravityContact, 'auto');
  assert.equal(DEFAULT_SETTINGS.gravityCore, false);
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?gc=full').gravityContact, 'full');
  assert.equal(settingsFromUrl(DEFAULT_SETTINGS, '?gc=soft').gravityContact, 'auto');
});

test('a spinning Ball turns a dot that rests on it under Gravity; the old fade did not', () => {
  const spinOf = (gravityContact) => {
    const world = restingDot({ gravityContact });
    for (let i = 0; i < 60; i += 1) {
      world.controlBall.setAngvel(6, true);
      world.step(DT);
    }
    return world.particles[0].angvel();
  };
  const full = spinOf('full');
  const fade = spinOf('auto');
  // Clockwise Ball, anticlockwise dot: like two gears.
  assert.ok(full < -1, `full gravity turns the dot: ${full}`);
  assert.ok(Math.abs(fade) < 0.1, `the fade left it still: ${fade}`);
});

for (const collisionMode of ['collision-physical', 'independence-overlapping']) {
  test(`a dot resting on the Ball under full Gravity stays still and silent (${collisionMode})`, () => {
    const world = restingDot({ collisionMode, gravityStrength: 2.5, contactRestitution: 0.87 });
    for (let i = 0; i < 60; i += 1) {
      world.step(DT);
    }
    let hits = 0;
    let fastest = 0;
    for (let i = 0; i < 60; i += 1) {
      const { impacts } = world.step(DT);
      hits += impacts.filter((impact) => impact.kind === 'ball-particle').length;
      fastest = Math.max(fastest, Math.abs(radialSpeed(world)));
    }
    assert.equal(hits, 0);
    assert.ok(fastest < 2, `no bounce on the Ball: ${fastest} px/s`);
  });
}

// Rapier's contacts give a little under load, so a dot pulled at Gravity 100
// rests slightly inside the Ball (4 px for a dot of size 29), and one that
// falls in from afar sinks deeper for a moment on arrival (about 40 px; 16
// with the old fade). Before the speed cap was kept for the force, it went
// through to the Ball's centre.
test('Gravity 100 does not pull a resting dot into the Ball', () => {
  const world = restingDot({ gravityStrength: 100, particleMass: 0.15, particleRadius: 29 });
  world.particles[0].setTranslation({ x: W / 2 + R + 29 + 150, y: H / 2 }, true);
  let deepest = 0;
  for (let i = 0; i < 240; i += 1) {
    world.step(DT);
    const c = world.controlBall.translation();
    const p = world.particles[0].translation();
    if (i >= 180) {
      deepest = Math.max(deepest, R + 29 - Math.hypot(p.x - c.x, p.y - c.y));
    }
  }
  assert.ok(deepest < 6, `rests at most a few px in: ${deepest}`);
});

test('the speed cap acts only along the pull, never across it', () => {
  // Moving across the pull at 1000 px/s, pulled down hard: the sideways speed
  // stays, the speed toward the centre stops at the cap.
  const next = pullWithinCap({ x: 1000, y: 0 }, 0, 300000, DT, 2400);
  assert.equal(next.x, 1000);
  assert.ok(Math.abs(next.y - 2400) < 1e-9);
  // Already at the cap toward the centre: nothing more is added.
  assert.deepEqual(pullWithinCap({ x: 0, y: 2400 }, 0, 300000, DT, 2400), { x: 0, y: 2400 });
});

// Gravity pulls toward the Ball's centre only, so it never changes a dot's
// rotation round the Ball. Before 2026-11-29 the cap on the whole speed
// braked a dot moving across a strong pull, and Gravity handed to Rapier as a
// force over its substeps lagged behind a moving dot and added rotation.
for (const collisionMode of ['collision-physical', 'independence-overlapping']) {
  for (const gravityStrength of [1, 18, 100]) {
    test(`a dot flung past the Ball keeps its rotation round it (${collisionMode}, Gravity ${gravityStrength})`, () => {
      const settings = {
        ...DEFAULT_SETTINGS,
        gravityContact: 'full',
        collisionMode,
        gravityMode: 'gravity',
        gravityStrength,
        particleCount: 1,
        particleRadius: 10,
        particleMass: 1,
        particleFriction: 0,
        particleLinearDamping: 0,
        controlBallRadius: 50,
        controlBallFriction: 0,
        contactRestitution: 1,
      };
      // A field too large to reach a wall.
      const size = 40000;
      const c = size / 2;
      const world = new DotpingPhysicsWorld(RAPIER, size, size, settings);
      world.controlBall.setTranslation({ x: c, y: c }, true);
      world.setPointer(true, c, c);
      const dot = world.particles[0];
      dot.setTranslation({ x: c + 300, y: c }, true);
      const pull = Math.min((32e6 * gravityStrength) / (300 * 300 + 45 * 45), 3600 * gravityStrength);
      dot.setLinvel({ x: 0, y: Math.min(0.8 * Math.sqrt(pull * 300), 2000) }, true);
      const rotation = () => {
        const p = dot.translation();
        const v = dot.linvel();
        return (p.x - c) * v.y - (p.y - c) * v.x;
      };
      const before = rotation();
      for (let i = 0; i < 300; i += 1) {
        world.step(DT);
      }
      const kept = rotation() / before;
      assert.ok(Math.abs(kept - 1) < 0.02, `kept ${kept}`);
    });
  }
}

test('a ring of dots pressed on a spinning Ball by Gravity 5 neither slows nor speeds it', () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    gravityContact: 'full',
    collisionMode: 'collision-physical',
    gravityMode: 'gravity',
    gravityStrength: 5,
    particleCount: 10,
    particleRadius: 29,
    particleMass: 0.15,
    particleFriction: 1,
    particleLinearDamping: 0,
    controlBallRadius: 64,
    controlBallMass: 1000,
    controlBallFriction: 1,
    controlBallLinearDamping: 100,
    contactRestitution: 0,
  };
  const world = new DotpingPhysicsWorld(RAPIER, 475, 607, settings);
  world.controlBall.setTranslation({ x: 237, y: 303 }, true);
  for (let i = 0; i < 180; i += 1) {
    world.step(DT);
  }
  world.controlBall.setAngvel(10, true);
  for (let i = 0; i < 1200; i += 1) {
    world.step(DT);
  }
  const spin = world.controlBall.angvel();
  assert.ok(Math.abs(spin - 10) < 0.2, `spin after 20 s: ${spin}`);
});

// The user's spinner (`Tama spinner test2`, 2026-11-29): ten dots of size 28
// pressed by Gravity 3.84 onto a Ball of size 65 spun at 10 rad/s. In one 60 Hz
// step they swept too far round the Ball, gained energy and flew off; the
// step is now split while they do (GRAVITY_SWEEP_PER_STEP).
test('dots pressed on a spinning Ball by Gravity stay on it (step split)', () => {
  let seed = 12345;
  const random = Math.random;
  Math.random = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  try {
    const settings = {
      ...DEFAULT_SETTINGS,
      gravityContact: 'full',
      // The split's time cap follows the machine's speed; keep a busy test
      // run from tripping it (see docs/troubleshooting.md).
      physicalTargetFps: 1,
      collisionMode: 'collision-physical',
      gravityMode: 'gravity',
      gravityStrength: 3.84,
      particleCount: 10,
      particleRadius: 28,
      particleMass: 0.15,
      particleFriction: 0.0056,
      particleLinearDamping: 0,
      controlBallRadius: 65,
      controlBallMass: 1000,
      controlBallFriction: 0.0056,
      controlBallLinearDamping: 100,
      contactRestitution: 0.11,
      wallRestitution: 1,
    };
    const world = new DotpingPhysicsWorld(RAPIER, 607, 475, settings);
    world.controlBall.setTranslation({ x: 303, y: 237 }, true);
    for (let i = 0; i < 300; i += 1) {
      world.step(DT);
    }
    world.controlBall.setAngvel(10, true);
    let furthest = 0;
    let split = 0;
    for (let i = 0; i < 1200; i += 1) {
      split += world.step(DT).metrics.pieces ? 1 : 0;
      const c = world.controlBall.translation();
      for (const dot of world.particles) {
        const p = dot.translation();
        furthest = Math.max(furthest, Math.hypot(p.x - c.x, p.y - c.y) - 93);
      }
    }
    assert.ok(split > 0, 'the step was split');
    assert.ok(furthest < 5, `dots stay on the Ball: ${furthest} px`);
  } finally {
    Math.random = random;
  }
});

// `Gravity reaction` (Mode card, 2026-12-01): each dot pulls a released Ball
// back as hard as the Ball's Gravity pulls it (Newton's third law). One-way, a
// dot resting on a released Ball pushes it away for ever (`19. Pong Kira
// Music`, with `?gc=full`; with the fade, a row of dots does).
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
    // m a / M = 0.15 x about 4,100 / 200: some 14 px in 3 s.
    assert.ok(drift(false) > 5, `one-way: ${drift(false)} px`);
    assert.ok(drift(true) < 1, `with the reaction: ${drift(true)} px`);
  });
}
