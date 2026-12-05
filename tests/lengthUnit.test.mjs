// Rapier length unit (spec `Proposed Rapier Length Unit 10`): at the old
// value 1, Rapier pushed overlapping dots apart at about 9 px/s at most, so a
// Physical crowd pulled onto the Ball by Gravity sank into itself. The
// default 10 keeps the dots apart. See
// docs/tech/rapier-length-unit-in-a-pixel-world.md.
import test from 'node:test';
import assert from 'node:assert/strict';

import RAPIER from '@dimforge/rapier2d-compat';

import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';

await RAPIER.init();

const DT = 1 / 60;
const WIDTH = 360;
const HEIGHT = 800;
const RADIUS = 4;

// A smaller bench D: Physical collision, Gravity 1, the Ball held centred.
function deepPairsAfterGathering(lengthUnit) {
  const original = Math.random;
  let state = 7;
  Math.random = () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
  let world;
  try {
    world = new DotpingPhysicsWorld(RAPIER, WIDTH, HEIGHT, {
      ...DEFAULT_SETTINGS,
      collisionMode: 'collision-physical',
      gravityMode: 'gravity',
      gravityStrength: 1,
      particleCount: 400,
      particleRadius: RADIUS,
      rapierLengthUnit: lengthUnit,
    });
  } finally {
    Math.random = original;
  }
  world.setPointer(true, WIDTH / 2, HEIGHT / 2);
  for (let step = 0; step < 360; step += 1) {
    world.step(DT);
  }
  const dots = world.snapshot().particles;
  let deep = 0;
  for (let i = 0; i < dots.length; i += 1) {
    for (let j = i + 1; j < dots.length; j += 1) {
      const overlap = RADIUS * 2 - Math.hypot(dots[i].x - dots[j].x, dots[i].y - dots[j].y);
      if (overlap > RADIUS / 2) {
        deep += 1;
      }
    }
  }
  return deep;
}

test('the default Rapier length unit is 10', () => {
  assert.equal(DEFAULT_SETTINGS.rapierLengthUnit, 10);
});

test('a Physical crowd under Gravity keeps its dots apart at the default length unit', () => {
  const old = deepPairsAfterGathering(1);
  const current = deepPairsAfterGathering(DEFAULT_SETTINGS.rapierLengthUnit);
  assert.ok(old > 20, `the old unit should show sinking (deep pairs ${old})`);
  assert.ok(current * 5 < old, `deep pairs ${current} at the default against ${old} at 1`);
});
