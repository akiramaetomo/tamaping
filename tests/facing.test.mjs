// `Turn time` and `Keel`. Spec: `Turn time`, `Proposed: Keel`.
import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier2d-compat';
import { Facing, headingDelta, keelVelocity } from '../.test-build/sim/facing.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';
import { normalizePresetSettings, presetFromSettings } from '../.test-build/sim/presets.js';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';

await RAPIER.init();

const after = (seconds, turnTime, goal, fps = 60) => {
  const facing = new Facing(0);
  for (let frame = 0; frame < Math.round(seconds * fps); frame += 1) {
    facing.update(goal, turnTime, 1 / fps);
  }
  return facing.angle;
};
const left = (angle, goal) => Math.abs(headingDelta(angle, goal));

test('Turn time 0 faces the way of motion at once', () => {
  const facing = new Facing(0);
  assert.equal(facing.update(3, 0, 1 / 60), 3);
});

test('a half turn takes about Turn time, at both ends of the slider', () => {
  for (const turnTime of [0.05, 1, 3]) {
    assert.ok(left(after(turnTime, turnTime, Math.PI), Math.PI) < Math.PI * 0.08, `${turnTime} done`);
  }
  assert.ok(left(after(0.25, 1, Math.PI), Math.PI) > Math.PI * 0.5, 'starts gently');
});

test('the frame rate does not change the turn, and it never overshoots', () => {
  assert.ok(Math.abs(after(0.5, 1, 2, 30) - after(0.5, 1, 2, 120)) < 1e-9);
  for (let seconds = 0; seconds < 4; seconds += 0.1) {
    assert.ok(after(seconds, 1, 2) <= 2 + 1e-9);
  }
});

test('a goal that trembles right behind does not stop the turn', () => {
  const facing = new Facing(0);
  for (let frame = 0; frame < 60; frame += 1) {
    facing.update(Math.PI + (frame % 2 ? 0.1 : -0.1), 1, 1 / 60);
  }
  assert.ok(left(facing.angle, Math.PI) < 0.4, `${facing.angle}`);
});

test('works keep Turn time; older ones have 0', () => {
  const saved = presetFromSettings({ ...DEFAULT_SETTINGS, particleTurnTime: 1.5 });
  assert.equal(normalizePresetSettings(saved).particleTurnTime, 1.5);
  const { particleTurnTime: _a, ...old } = saved;
  assert.equal(normalizePresetSettings(old).particleTurnTime, 0);
  assert.equal(normalizePresetSettings({ ...saved, particleTurnTime: 99 }).particleTurnTime, 3);
});

test('Keel turns the path toward the facing, keeps the speed and never passes it', () => {
  for (const keel of [0.5, 10, 1000]) {
    for (const side of [1, -1]) {
      const next = keelVelocity({ x: 60, y: 80 * side }, 0, keel, 1 / 60);
      assert.ok(Math.abs(Math.hypot(next.x, next.y) - 100) < 1e-9);
      assert.ok(next.y * side >= 0 && next.y * side < 80, `${keel}: ${next.y}`);
    }
  }
});

test('Keel leaves a body that moves tail first or straight sideways alone', () => {
  for (const velocity of [{ x: -50, y: 20 }, { x: 0, y: 50 }]) {
    assert.equal(keelVelocity(velocity, 0, 10, 1 / 60), velocity);
  }
});

test('in the world Keel bends paths only together with a Turn time', () => {
  const pathEnd = (particleTurnTime, particleKeel) => {
    const world = new DotpingPhysicsWorld(RAPIER, 400, 400, {
      ...DEFAULT_SETTINGS, particleCount: 1, particleRadius: 6, particleLinearDamping: 0,
      controlBallMode: 'touch', gravityMode: 'none', particleTurnTime, particleKeel,
    });
    const dot = world.particles[0];
    dot.setTranslation({ x: 200, y: 60 }, true);
    dot.setLinvel({ x: 100, y: 0 }, true);
    world.step(1 / 60);
    dot.setLinvel({ x: 60, y: 80 }, true);
    for (let step = 0; step < 60; step += 1) {
      world.step(1 / 60);
    }
    return { ...dot.translation(), facing: world.snapshot().particles[0].facing };
  };
  const plain = pathEnd(0, 0);
  assert.equal(plain.facing, undefined);
  assert.deepEqual(pathEnd(1, 0), plain);
  assert.deepEqual(pathEnd(0, 5), plain);
  const kept = pathEnd(1, 5);
  assert.ok(kept.x > plain.x + 10, `${kept.x} against ${plain.x}`);
  assert.ok(Number.isFinite(kept.facing));
});

test('works keep Keel; older ones have 0', () => {
  const saved = presetFromSettings({ ...DEFAULT_SETTINGS, particleKeel: 3 });
  assert.equal(normalizePresetSettings(saved).particleKeel, 3);
  const { particleKeel: _k, ...old } = saved;
  assert.equal(normalizePresetSettings(old).particleKeel, 0);
});
