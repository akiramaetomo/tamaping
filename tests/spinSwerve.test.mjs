import test from 'node:test';
import assert from 'node:assert/strict';

import RAPIER from '@dimforge/rapier2d-compat';

import {
  SWERVE_RATE,
  swerveRateFromStrength,
  swerveVelocity,
} from '../.test-build/sim/ballSwerve.js';
import {
  SPIN_GRIP_MARGIN,
  captureSpinGrip,
  stepSpinGrip,
} from '../.test-build/sim/spinGrip.js';
import { PRESET_EXPORT_SCHEMA_VERSION, normalizePresetSettings } from '../.test-build/sim/presets.js';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';

await RAPIER.init();

const DT = 1 / 60;
const R = 40;

// Screen coordinates: +y is down, a positive angle or spin is clockwise.

test('swerve keeps the speed; clockwise curves right, anticlockwise left', () => {
  const up = { x: 0, y: -300 };
  const clockwise = swerveVelocity(up, 10, SWERVE_RATE, DT);
  const anticlockwise = swerveVelocity(up, -10, SWERVE_RATE, DT);
  assert.ok(clockwise.x > 0, `right: ${clockwise.x}`);
  assert.ok(anticlockwise.x < 0, `left: ${anticlockwise.x}`);
  assert.ok(Math.abs(Math.hypot(clockwise.x, clockwise.y) - 300) < 1e-9);
  // The turn is rate x spin x dt, whatever the speed.
  const slow = swerveVelocity({ x: 0, y: -30 }, 10, SWERVE_RATE, DT);
  const turn = (v) => Math.atan2(v.x, -v.y);
  assert.ok(Math.abs(turn(slow) - turn(clockwise)) < 1e-12);
  assert.ok(Math.abs(turn(clockwise) - SWERVE_RATE * 10 * DT) < 1e-12);
  assert.deepEqual(swerveVelocity(up, 0, SWERVE_RATE, DT), up);
});

test('swerve strength 50 is the base rate and doubles every 25', () => {
  assert.equal(swerveRateFromStrength(50), SWERVE_RATE);
  assert.ok(Math.abs(swerveRateFromStrength(75) - 2 * SWERVE_RATE) < 1e-12);
  assert.ok(Math.abs(swerveRateFromStrength(0) - SWERVE_RATE / 4) < 1e-12);
  assert.ok(Math.abs(swerveRateFromStrength(100) - SWERVE_RATE * 4) < 1e-12);
});

test('a press away from the Ball does not grip; one past the rim grips the rim', () => {
  const ball = { x: 100, y: 100, angle: 0, radius: R };
  assert.equal(captureSpinGrip(ball, 100 + R + SPIN_GRIP_MARGIN + 1, 100), null);
  const nearRim = captureSpinGrip(ball, 100 - R - SPIN_GRIP_MARGIN / 2, 100);
  assert.ok(Math.abs(nearRim.localX + R) < 1e-9 && Math.abs(nearRim.localY) < 1e-9);
  // The held point is kept in the Ball's own frame.
  const turned = captureSpinGrip({ ...ball, angle: Math.PI / 2 }, 100, 100 + 20);
  assert.ok(Math.abs(turned.localX - 20) < 1e-9 && Math.abs(turned.localY) < 1e-9);
});

test('holding the centre gives no spin and keeps the centre on the finger', () => {
  const grip = captureSpinGrip({ x: 100, y: 100, angle: 0, radius: R }, 100, 100);
  const held = stepSpinGrip(grip, { angle: 0, angvel: 2, radius: R }, 130, 60, DT);
  assert.equal(held.angvel, 2);
  assert.ok(Math.abs(held.centreX - 130) < 1e-9 && Math.abs(held.centreY - 60) < 1e-9);
});

test('holding the left edge and pushing forward spins the Ball clockwise', () => {
  const grip = captureSpinGrip({ x: 100, y: 100, angle: 0, radius: R }, 100 - R, 100);
  const speed = 300;
  const held = stepSpinGrip(grip, { angle: 0, angvel: 0, radius: R }, 100 - R, 100 - speed * DT, DT);
  // Pivot at the rim: I about the pivot is R^2/2 + R^2, so spin = 2 v / (3 R).
  assert.ok(Math.abs(held.angvel - (2 * speed) / (3 * R)) < 1e-9, `${held.angvel}`);
  // The right edge pushed forward spins it anticlockwise.
  const right = captureSpinGrip({ x: 100, y: 100, angle: 0, radius: R }, 100 + R, 100);
  assert.ok(stepSpinGrip(right, { angle: 0, angvel: 0, radius: R }, 100 + R, 100 - speed * DT, DT).angvel < 0);
});

// Plate spinning: the finger holds the Ball near its rim and circles, and the
// Ball is swung round the same way. Seen from the circling finger, the Ball is
// a pendulum, so small circles near the rim only make it wobble; circles about
// as large as the Ball swing it round at the circling rate, and a little Spin
// damping (applied here as Rapier does) lets it settle there.
function circleSpin(direction, loopRadii) {
  const grip = captureSpinGrip({ x: 100, y: 100, angle: 0, radius: R }, 100 - R * 0.8, 100);
  const centre = { x: 100 - R * 0.8, y: 100 };
  const loop = R * loopRadii;
  const rate = 2 * Math.PI * 2 * direction; // two turns per second
  const damping = 2;
  let angle = 0;
  let angvel = 0;
  let sum = 0;
  const steps = 240;
  for (let index = 1; index <= steps; index += 1) {
    // Ease the circle in so the first step does not jerk the pivot.
    const phase = rate * index * DT;
    const ease = Math.min(1, index / 30);
    const px = centre.x + loop * ease * (Math.cos(phase) - 1);
    const py = centre.y + loop * ease * Math.sin(phase);
    const held = stepSpinGrip(grip, { angle, angvel, radius: R }, px, py, DT);
    angvel = held.angvel / (1 + damping * DT);
    angle += angvel * DT;
    if (index > steps - 60) {
      sum += angvel;
    }
  }
  return sum / 60;
}

test('circling the finger swings the Ball round the same way, at the circling rate', () => {
  const circling = 2 * Math.PI * 2;
  const clockwise = circleSpin(1, 1.5);
  const anticlockwise = circleSpin(-1, 1.5);
  assert.ok(Math.abs(clockwise - circling) < circling * 0.3, `clockwise mean spin ${clockwise}`);
  assert.ok(Math.abs(anticlockwise + circling) < circling * 0.3, `anticlockwise mean spin ${anticlockwise}`);
});

test('small circles near the rim only wobble the Ball; they do not swing it round', () => {
  const circling = 2 * Math.PI * 2;
  assert.ok(Math.abs(circleSpin(1, 0.25)) < circling / 4);
});

function seededWorld(settings) {
  const original = Math.random;
  let state = 7;
  Math.random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const world = new DotpingPhysicsWorld(RAPIER, 360, 800, settings);
  Math.random = original;
  return world;
}

const SCENE = {
  ...DEFAULT_SETTINGS,
  particleCount: 30,
  controlBallRadius: R,
  controlBallLinearDamping: 0,
  gravityMode: 'antigravity',
  gravityStrength: 0.5,
};

test('with every spin setting off, the world matches a world without the swerve step', () => {
  const run = (removeStep) => {
    const world = seededWorld(SCENE);
    if (removeStep) {
      world.applyBallSwerve = () => {};
    }
    world.controlBall.setLinvel({ x: 180, y: -240 }, true);
    world.controlBall.setAngvel(6, true);
    for (let index = 0; index < 240; index += 1) {
      world.step(DT);
    }
    return world.snapshot();
  };
  assert.deepEqual(run(false), run(true));
});

// `ballSpinInput` chooses the way, as `Spin Lab` does (`setHandSpinMode`).
function pressAndDrag({ ballSpinInput, ...settings }, from, to, steps = 20) {
  const world = seededWorld({ ...SCENE, gravityMode: 'none', particleCount: 0, ...settings });
  world.setHandSpinMode({ input: ballSpinInput ?? 'off', turnBy: 'grip' });
  world.controlBall.setTranslation({ x: 180, y: 600 }, true);
  // The press itself, then the drag.
  world.setPointer(true, from.x, from.y);
  for (let index = 1; index <= steps; index += 1) {
    const t = index / steps;
    world.setPointer(true, from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
    world.step(DT);
  }
  return world;
}

test('a Ball pressed at its centre moves the same with Pivot on or off', () => {
  const run = (ballSpinInput) => {
    const world = pressAndDrag({ ballSpinInput }, { x: 180, y: 600 }, { x: 220, y: 400 });
    return world.snapshot().controlBall;
  };
  assert.deepEqual(run('pivot'), run('off'));
});

test('held by its left edge and pushed up, the Ball spins clockwise and keeps it on release', () => {
  const world = pressAndDrag({ ballSpinInput: 'pivot' }, { x: 180 - R, y: 600 }, { x: 180 - R, y: 400 });
  const held = world.controlBall.angvel();
  assert.ok(held > 0.5, `spin while held ${held}`);
  world.setPointer(false, 180 - R, 400);
  world.step(DT);
  assert.ok(Math.abs(world.controlBall.angvel() - held) < Math.abs(held) * 0.2, 'spin kept');
  // Without Pivot the same press brings the centre to the finger: no spin.
  const plain = pressAndDrag({ ballSpinInput: 'off' }, { x: 180 - R, y: 600 }, { x: 180 - R, y: 400 });
  assert.equal(plain.controlBall.angvel(), 0);
});

test('a released clockwise Ball curves right with Swerve, flies straight without', () => {
  const run = (ballSwerve) => {
    const world = seededWorld({ ...SCENE, gravityMode: 'none', particleCount: 0, ballSwerve });
    world.controlBall.setTranslation({ x: 180, y: 700 }, true);
    world.controlBall.setLinvel({ x: 0, y: -300 }, true);
    world.controlBall.setAngvel(8, true);
    // Half a second: a turn of 0.15 x 8 x 0.5 = 0.6 rad, clear of the walls.
    for (let index = 0; index < 30; index += 1) {
      world.step(DT);
    }
    return { position: world.controlBall.translation(), velocity: world.controlBall.linvel() };
  };
  const straight = run(false);
  const curved = run(true);
  assert.ok(Math.abs(straight.position.x - 180) < 1e-6);
  assert.ok(curved.position.x > 200, `curved right to x=${curved.position.x}`);
  assert.ok(Math.abs(Math.hypot(curved.velocity.x, curved.velocity.y) - 300) < 1, 'speed kept');
});

test('Swerve does nothing while the Ball is held', () => {
  const run = (ballSwerve) =>
    pressAndDrag({ ballSpinInput: 'pivot', ballSwerve }, { x: 180 - R, y: 600 }, { x: 180 - R, y: 400 })
      .snapshot().controlBall;
  assert.deepEqual(run(true), run(false));
});

test('Spin damping slows the Ball spin; 0 keeps it', () => {
  const spinAfter = (ballSpinDamping) => {
    const world = seededWorld({ ...SCENE, gravityMode: 'none', particleCount: 0, ballSpinDamping });
    world.controlBall.setAngvel(10, true);
    for (let index = 0; index < 60; index += 1) {
      world.step(DT);
    }
    return world.controlBall.angvel();
  };
  // Rapier keeps spin in 32-bit floats.
  assert.ok(Math.abs(spinAfter(0) - 10) < 1e-3);
  const damped = spinAfter(1);
  // About 10 / (1 + dt)^60 = 3.70 after one second at damping 1.
  assert.ok(damped > 3.3 && damped < 4.1, `${damped}`);
});

test('Particle spin damping slows dots on both engines; 0 keeps their spin', () => {
  for (const collisionMode of ['independence-overlapping', 'collision-physical']) {
    const spinAfter = (particleSpinDamping) => {
      const world = seededWorld({
        ...SCENE,
        collisionMode,
        gravityMode: 'none',
        particleCount: 1,
        particleSpinDamping,
      });
      world.arrangeParticlesToTargets([{ x: 60, y: 60, vx: 0, vy: 0 }]);
      world.particles[0].setAngvel?.(10, true);
      if (world.particles[0].setAngvel === undefined) {
        world.overlap.angvel[0] = 10;
      }
      for (let index = 0; index < 60; index += 1) {
        world.step(DT);
      }
      return world.particles[0].angvel();
    };
    assert.ok(Math.abs(spinAfter(0) - 10) < 1e-3, collisionMode);
    const damped = spinAfter(1);
    assert.ok(damped > 3.3 && damped < 4.1, `${collisionMode}: ${damped}`);
  }
});

test('presets without the spin fields apply off, 50 and 0; schema 17', () => {
  assert.equal(PRESET_EXPORT_SCHEMA_VERSION, 17);
  const missing = normalizePresetSettings({});
  assert.equal(missing.ballSpinByHand, false);
  assert.equal(missing.ballSpinDrive, 0);
  assert.equal(missing.ballSpinMotor, false);
  // `Torque` (2026-12-05): presets from before it load the motor then, 1x.
  assert.equal(missing.ballSpinTorque, 1);
  assert.equal(normalizePresetSettings({ ballSpinTorque: 50 }).ballSpinTorque, 10);
  assert.equal(normalizePresetSettings({ ballSpinTorque: 0 }).ballSpinTorque, 0.1);
  assert.equal(normalizePresetSettings({ ballSpinTorque: 'x' }).ballSpinTorque, 1);
  assert.equal(normalizePresetSettings({ ballSpinTorque: 2.5 }).ballSpinTorque, 2.5);
  assert.equal(missing.ballSwerve, false);
  assert.equal(missing.ballSwerveStrength, 50);
  assert.equal(missing.ballSpinDamping, 0);
  assert.equal(missing.particleSpinDamping, 0);
  assert.equal('ballSpinInput' in missing, false);
  assert.equal('ballTurnBy' in missing, false);
  const stored = normalizePresetSettings({
    ballSpinGrip: true,
    ballSwerve: true,
    ballSwerveStrength: 500,
    ballSpinDamping: 2,
    particleSpinDamping: 'x',
  });
  // A schema 16 preset with `Spin grip` (Pivot) on loads with `Spin by hand`
  // on (user, 2026-12-03).
  assert.equal(stored.ballSpinByHand, true);
  assert.equal(normalizePresetSettings({ ballSpinGrip: false }).ballSpinByHand, false);
  // The branch-only `ballSpinInput`: any way but off is on.
  for (const [input, expected] of [['off', false], ['pivot', true], ['spinFlick', true], ['twist', true]]) {
    assert.equal(normalizePresetSettings({ ballSpinInput: input }).ballSpinByHand, expected, input);
  }
  // The new key wins over the old ones; bad values fall back.
  assert.equal(normalizePresetSettings({ ballSpinByHand: false, ballSpinGrip: true }).ballSpinByHand, false);
  const bad = normalizePresetSettings({ ballSpinByHand: 'yes', ballSpinInput: 'spin', ballSpinDrive: 999 });
  assert.equal(bad.ballSpinByHand, false);
  // Held at the top, 1000 rpm (100 pi / 3 rad/s).
  assert.equal(bad.ballSpinDrive, (100 * Math.PI) / 3);
  // `Motor`, before it existed: connected exactly when `Spin drive` was not
  // 0 (0 then meant no motor), so old presets behave as before. The new key
  // wins; a bad one falls back the same way.
  assert.equal(bad.ballSpinMotor, true);
  assert.equal(normalizePresetSettings({ ballSpinDrive: 0 }).ballSpinMotor, false);
  assert.equal(normalizePresetSettings({ ballSpinDrive: -3 }).ballSpinMotor, true);
  assert.equal(normalizePresetSettings({ ballSpinDrive: 0, ballSpinMotor: true }).ballSpinMotor, true);
  assert.equal(normalizePresetSettings({ ballSpinDrive: 5, ballSpinMotor: false }).ballSpinMotor, false);
  assert.equal(normalizePresetSettings({ ballSpinDrive: 5, ballSpinMotor: 'on' }).ballSpinMotor, true);
  assert.equal(stored.ballSwerve, true);
  assert.equal(stored.ballSwerveStrength, 100);
  assert.equal(stored.ballSpinDamping, 2);
  assert.equal(stored.particleSpinDamping, 0);
});
