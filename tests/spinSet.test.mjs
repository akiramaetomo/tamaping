import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { SPIN_SET_FRICTION, SPIN_SET_WALL_FRICTION, spinSetPatch } from '../.test-build/sim/spinSet.js';

// `Spin set` (Spin card, 2026-12-13): one press readies spinning. It sets
// both Turns to Spin and Spin by hand on, and only raises the frictions.

test('Spin set from the defaults: Turn Spin on both cards, Spin by hand on, frictions raised', () => {
  const patch = spinSetPatch({ ...DEFAULT_SETTINGS });
  assert.deepEqual(patch, {
    ballShapeTurn: 'spin',
    particleShapeTurn: 'spin',
    ballSpinByHand: true,
    controlBallFriction: SPIN_SET_FRICTION,
    particleFriction: SPIN_SET_FRICTION,
    wallFriction: SPIN_SET_WALL_FRICTION,
  });
});

test('Spin set only raises: a higher friction is kept, a zero or non-finite one is raised', () => {
  const high = spinSetPatch({ ...DEFAULT_SETTINGS, controlBallFriction: 0.9, particleFriction: 0.8, wallFriction: 1 });
  assert.equal(high.controlBallFriction, 0.9);
  assert.equal(high.particleFriction, 0.8);
  assert.equal(high.wallFriction, 1);
  const low = spinSetPatch({ ...DEFAULT_SETTINGS, controlBallFriction: 0, particleFriction: Number.NaN, wallFriction: 0.2 });
  assert.equal(low.controlBallFriction, SPIN_SET_FRICTION);
  assert.equal(low.particleFriction, SPIN_SET_FRICTION);
  assert.equal(low.wallFriction, SPIN_SET_WALL_FRICTION);
});

test('Spin set touches only its six settings and is the same when pressed again', () => {
  const settings = { ...DEFAULT_SETTINGS, ballShapeTurn: 'motion', particleShapeTurn: 'off' };
  const patch = spinSetPatch(settings);
  assert.deepEqual(Object.keys(patch).sort(), [
    'ballShapeTurn', 'ballSpinByHand', 'controlBallFriction', 'particleFriction', 'particleShapeTurn', 'wallFriction',
  ]);
  const applied = { ...settings, ...patch };
  assert.deepEqual(spinSetPatch(applied), patch);
});
