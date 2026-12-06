// A preset switch starts the work from its initial state. Spec: `Proposed: a
// preset switch starts the work from its initial state`.
import test from 'node:test';
import assert from 'node:assert/strict';

import RAPIER from '@dimforge/rapier2d-compat';

import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';
import { DEFAULT_PRESET_START } from '../.test-build/sim/presetStart.js';
import {
  presetSwitchDebugLines,
  presetSwitchFromParams,
  presetSwitchRebuilds,
} from '../.test-build/app/presetSwitch.js';

await RAPIER.init();

const WIDTH = 360;
const HEIGHT = 800;
const STEP = 1 / 120;
// 1000 rpm, the top of `Motor speed`.
const TOP_DRIVE = (1000 * 2 * Math.PI) / 60;

const ENGINES = {
  rapier: {},
  overlap: { collisionMode: 'independence-overlapping', overlapEngine: 'js' },
};

function world(overrides = {}) {
  return new DotpingPhysicsWorld(RAPIER, WIDTH, HEIGHT, {
    ...DEFAULT_SETTINGS,
    particleCount: 40,
    gravityMode: 'none',
    ...overrides,
  });
}

// The state the world would carry into a rebuild: the Ball, then every dot.
const stateOf = (physics) => physics.captureState();

// Gives the Ball and every dot a spin and a turned angle, as a running work
// leaves them. The overlap engine keeps its dots in a store.
function leaveTurning(physics) {
  physics.controlBall.setAngvel(40, true);
  physics.controlBall.setRotation(1.2, true);
  physics.particles.forEach((particle, index) => {
    if (particle.setAngvel) {
      particle.setAngvel(7, true);
      particle.setRotation(0.8, true);
    } else {
      particle.store.angvel[index] = 7;
      particle.store.angle[index] = 0.8;
    }
  });
}

// A preset switch: the new settings, then the start.
function switchPreset(physics, settings, fresh) {
  physics.updateSettings(settings, fresh);
  physics.applyStart(DEFAULT_PRESET_START, null, () => 0.5);
}

test('the URL switch: fresh by default, `?presetswitch=keep` keeps the old way', () => {
  assert.equal(presetSwitchFromParams(new URLSearchParams('')), 'fresh');
  assert.equal(presetSwitchFromParams(new URLSearchParams('presetswitch=keep')), 'keep');
  assert.equal(presetSwitchFromParams(new URLSearchParams('presetswitch=KEEP ')), 'keep');
  assert.equal(presetSwitchFromParams(new URLSearchParams('presetswitch=other')), 'fresh');
  assert.equal(presetSwitchRebuilds('fresh', false), true);
  assert.equal(presetSwitchRebuilds('fresh', true), false, 'a bench keeps its own fresh build');
  assert.equal(presetSwitchRebuilds('keep', false), false);
  assert.deepEqual(presetSwitchDebugLines('fresh'), []);
  assert.deepEqual(presetSwitchDebugLines('keep'), ['preset_switch=keep']);
});

for (const [engine, overrides] of Object.entries(ENGINES)) {
  test(`${engine}: a fresh switch leaves no spin and no turned angle`, () => {
    const settings = { ...DEFAULT_SETTINGS, particleCount: 40, gravityMode: 'none', ...overrides };
    const physics = world(overrides);
    leaveTurning(physics);
    switchPreset(physics, { ...settings, ballSpinMotor: false }, true);
    const { control, particles } = stateOf(physics);
    assert.equal(control.angvel, 0);
    assert.equal(control.angle, 0);
    assert.equal(particles.length, 40);
    for (const particle of particles) {
      assert.equal(particle.angvel ?? 0, 0);
      assert.equal(particle.angle ?? 0, 0);
    }
  });

  test(`${engine}: without a fresh build the spin carries over (\`?presetswitch=keep\`)`, () => {
    const settings = { ...DEFAULT_SETTINGS, particleCount: 40, gravityMode: 'none', ...overrides };
    const physics = world(overrides);
    leaveTurning(physics);
    switchPreset(physics, { ...settings, ballSpinMotor: false }, false);
    const { control } = stateOf(physics);
    assert.ok(Math.abs(control.angvel - 40) < 1e-6, `spin ${control.angvel}`);
  });
}

// Motor on at 1000 rpm, then a work without the motor, then one with it, at
// both ends of Weight. No dots, so nothing but the motor turns the Ball.
for (const weight of [0.1, 1000]) {
  test(`Weight ${weight}: the previous work's spin stops, and a motor starts from rest`, () => {
    const base = { ...DEFAULT_SETTINGS, particleCount: 0, gravityMode: 'none', controlBallMass: weight };
    const motorOn = { ...base, ballSpinMotor: true, ballSpinDrive: TOP_DRIVE };
    const physics = world(motorOn);
    for (let step = 0; step < 120 * 30; step += 1) {
      physics.step(STEP);
    }
    assert.ok(physics.ballSpin > TOP_DRIVE * 0.5, `spun up: ${physics.ballSpin}`);

    switchPreset(physics, { ...base, ballSpinMotor: false }, true);
    assert.equal(physics.ballSpin, 0);
    for (let step = 0; step < 120; step += 1) {
      physics.step(STEP);
    }
    assert.equal(physics.ballSpin, 0, 'a work without the motor stays still');

    switchPreset(physics, motorOn, true);
    assert.equal(physics.ballSpin, 0, 'the new work starts from rest');
    physics.step(STEP);
    const first = physics.ballSpin;
    assert.ok(first > 0 && first <= TOP_DRIVE + 1e-3, `the motor turns it: ${first}`);
    if (weight >= 1000) {
      // A heavy Ball spins up over many steps; a light one reaches the
      // motor's speed within a step (its drive time is under a step).
      assert.ok(first < TOP_DRIVE * 0.5, `rises gradually: ${first}`);
      for (let step = 0; step < 60; step += 1) {
        physics.step(STEP);
      }
      assert.ok(physics.ballSpin > first, 'and rises');
    }
  });
}
