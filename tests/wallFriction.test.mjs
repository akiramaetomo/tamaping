import test from 'node:test';
import assert from 'node:assert/strict';

import RAPIER from '@dimforge/rapier2d-compat';

import {
  PRESS_FULL_ACCEL,
  PRESS_STRENGTHS,
  clampPressStrength,
  formatPressStrength,
  pressStrengthFromSlider,
  sliderFromPressStrength,
  motorWallStep, pressMassScale, wallFrictionBounce,
  wallPressDecel,
  wallPressSpin,
} from '../.test-build/sim/wallFriction.js';
import { settingsFromUrl } from '../.test-build/app/urlSettings.js';
import { normalizePresetSettings } from '../.test-build/sim/presets.js';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';

await RAPIER.init();

// Screen coordinates: +y is down, a positive spin is clockwise. The top wall's
// normal into the field is (0, 1); its tangent t = (-ny, nx) = (-1, 0).
const TOP = [0, 1];
const radius = 50;

test('no wall friction leaves the bounce as it was', () => {
  assert.deepEqual(wallFrictionBounce(400, 320, 5, radius, ...TOP, 720, 0), { vx: 400, vy: 320, angvel: 5 });
});

test('with enough friction the contact point stops sliding: v_t changes by s / 3', () => {
  const out = wallFrictionBounce(400, 320, 0, radius, ...TOP, 720, 10);
  // s = v.t - r w = -400; the Ball loses a third of its speed along the wall
  // and spins anticlockwise, rolling along it.
  assert.ok(Math.abs(out.vx - (400 - 400 / 3)) < 1e-9);
  assert.ok(Math.abs(out.angvel - -(2 * 400) / (3 * radius)) < 1e-9);
  const slide = -out.vx - radius * out.angvel;
  assert.ok(Math.abs(slide) < 1e-9, `rolling: ${slide}`);
  assert.equal(out.vy, 320);
});

test('friction is capped by friction x the bounce', () => {
  const out = wallFrictionBounce(400, 320, 0, radius, ...TOP, 30, 0.5);
  assert.ok(Math.abs(out.vx - (400 - 15)) < 1e-9);
});

test('a Ball already rolling along the wall is not changed', () => {
  // w = v.t / r: the contact point does not slide.
  const out = wallFrictionBounce(400, 320, -8, radius, ...TOP, 720, 1);
  assert.deepEqual(out, { vx: 400, vy: 320, angvel: -8 });
});

test('spin one way gives a steeper bounce, the other way a shallower one', () => {
  const steep = wallFrictionBounce(400, 320, 8, radius, ...TOP, 720, 1);
  const shallow = wallFrictionBounce(400, 320, -16, radius, ...TOP, 720, 1);
  assert.ok(steep.vx < 400, `less speed along the wall: ${steep.vx}`);
  assert.ok(shallow.vx > 400, `more speed along the wall: ${shallow.vx}`);
});

test('missing wall friction in a preset means 0 (walls do not grip, as before)', () => {
  assert.equal(DEFAULT_SETTINGS.wallFriction, 0);
  assert.equal(normalizePresetSettings({}).wallFriction, 0);
  assert.equal(normalizePresetSettings({ wallFriction: 3 }).wallFriction, 1);
});

// A released Ball, not spinning, thrown up and to the right at the top wall.
function throwAtWall(collisionMode, wallFriction, spin) {
  const settings = {
    ...DEFAULT_SETTINGS,
    collisionMode,
    particleCount: 0,
    controlBallRadius: radius,
    controlBallFriction: 1,
    controlBallLinearDamping: 0,
    wallRestitution: 0.8,
    wallFriction,
  };
  const world = new DotpingPhysicsWorld(RAPIER, 800, 600, settings);
  world.controlBall.setTranslation({ x: 300, y: 200 }, true);
  world.controlBall.setLinvel({ x: 400, y: -400 }, true);
  world.controlBall.setAngvel(spin, true);
  for (let i = 0; i < 40; i += 1) {
    world.step(1 / 60);
  }
  return { v: world.controlBall.linvel(), spin: world.controlBall.angvel() };
}

for (const collisionMode of ['collision-physical', 'independence-overlapping']) {
  test(`Wall friction turns and spins a Ball at a wall (${collisionMode})`, () => {
    const plain = throwAtWall(collisionMode, 0, 0);
    assert.ok(Math.abs(plain.v.x - 400) < 1, `no grip: ${plain.v.x}`);
    assert.equal(plain.spin, 0);
    const gripped = throwAtWall(collisionMode, 1, 0);
    assert.ok(Math.abs(gripped.v.x - 267) < 3, `a third slower along the wall: ${gripped.v.x}`);
    assert.ok(Math.abs(gripped.spin - -5.33) < 0.1, `spins anticlockwise: ${gripped.spin}`);
  });
}

// A held Ball pressed on a wall (spec `Proposed: a held Ball pressed on a
// wall`). The left wall's normal into the field is (1, 0); t = (0, 1).
const LEFT = [1, 0];
const DT = 1 / 60;

test('pressing with no press or no friction leaves the spin', () => {
  assert.equal(wallPressSpin(20, 0, 0, 60, ...LEFT, 0, 0.25, DT), 20);
  assert.equal(wallPressSpin(20, 0, 0, 60, ...LEFT, 1, 0, DT), 20);
});

test('a still, pressed Ball loses spin at 2 mu a press / r per second, harder press faster', () => {
  const mu = 0.25;
  for (const press of [0.1, 0.5, 1]) {
    const after = wallPressSpin(20, 0, 0, 60, ...LEFT, press, mu, DT);
    const expected = 20 - (2 * mu * PRESS_FULL_ACCEL * press * DT) / 60;
    assert.ok(Math.abs(after - expected) < 1e-9, `press ${press}: ${after} vs ${expected}`);
  }
  // Past full, the press stays full.
  assert.equal(wallPressSpin(20, 0, 0, 60, ...LEFT, 3, mu, DT), wallPressSpin(20, 0, 0, 60, ...LEFT, 1, mu, DT));
  // Either way round.
  assert.ok(Math.abs(wallPressSpin(-20, 0, 0, 60, ...LEFT, 1, mu, DT) + wallPressSpin(20, 0, 0, 60, ...LEFT, 1, mu, DT)) < 1e-9);
});

test('pressing stops the spin and does not turn it the other way', () => {
  let spin = 0.5;
  for (let i = 0; i < 30; i += 1) {
    spin = wallPressSpin(spin, 0, 0, 60, ...LEFT, 1, 1, DT);
  }
  assert.ok(Math.abs(spin) < 1e-9, `${spin}`);
});

test('a pressed Ball moved along the wall is brought to roll: w = v.t / r', () => {
  // Moving down the left wall (t = (0, 1)) at 300 px/s.
  let spin = 0;
  for (let i = 0; i < 120; i += 1) {
    spin = wallPressSpin(spin, 0, 300, 60, ...LEFT, 1, 0.25, DT);
  }
  assert.ok(Math.abs(spin - 300 / 60) < 1e-9, `${spin}`);
});

// A held Ball spinning at 20 rad/s, pressed on the left wall with the finger
// `depth` px past where the wall stops the Ball.
function pressOnWall(collisionMode, depth, search = '', seconds = 0.5, extra = {}) {
  const settings = settingsFromUrl({
    ...DEFAULT_SETTINGS,
    collisionMode,
    particleCount: 0,
    controlBallRadius: 60,
    controlBallFriction: 0.5,
    controlBallLinearDamping: 0,
    ballSpinDamping: 0,
    wallFriction: 0.5,
    ...extra,
  }, search);
  const world = new DotpingPhysicsWorld(RAPIER, 800, 600, settings);
  world.controlBall.setTranslation({ x: 60, y: 300 }, true);
  world.controlBall.setLinvel({ x: 0, y: 0 }, true);
  world.setPointer(true, 60, 300);
  world.step(DT);
  world.controlBall.setAngvel(20, true);
  world.setPointer(true, 60 - depth, 300);
  let press = 0;
  for (let i = 0; i < Math.round(seconds / DT); i += 1) {
    world.step(DT);
    press = world.wallPress;
  }
  return { spin: world.controlBall.angvel(), press, x: world.controlBall.translation().x };
}

for (const collisionMode of ['collision-physical', 'independence-overlapping']) {
  test(`a held Ball pressed on a wall loses spin as hard as it is pressed (${collisionMode})`, () => {
    // mu = 0.25, r = 60: 2 mu a / r = 200 rad/s^2 at full press
    // (`PRESS_FULL_ACCEL` 24000 since 2026-12-05).
    const none = pressOnWall(collisionMode, 0);
    const light = pressOnWall(collisionMode, 5);
    const hard = pressOnWall(collisionMode, 60);
    assert.ok(Math.abs(none.spin - 20) < 0.1, `touching, not pressed: ${none.spin}`);
    assert.ok(Math.abs(light.press - 5 / 60) < 1e-9, `press ${light.press}`);
    assert.ok(Math.abs(light.spin - (20 - 200 * (5 / 60) * 0.5)) < 0.3, `light: ${light.spin}`);
    assert.ok(Math.abs(hard.spin) < 1e-6, `hard press stops it within 0.3 s: ${hard.spin}`);
    assert.ok(Math.abs(hard.x - 60) < 0.5, `the Ball stays at the wall: ${hard.x}`);
    const before = pressOnWall(collisionMode, 60, '?wallpress=off');
    assert.ok(Math.abs(before.spin - 20) < 0.1, `?wallpress=off keeps the spin: ${before.spin}`);
    assert.equal(before.press, 0);
  });
}

// The finger presses with a force (spec `Proposed: the finger presses a held
// Ball with a force, not an acceleration`): the same force on a heavier
// Ball is less acceleration; the default Weight 100 feels the reference.
test('the press scales with 100 / Weight, unless ?wallpress=accel', () => {
  assert.equal(pressMassScale(100), 1);
  assert.equal(pressMassScale(1000), 0.1);
  assert.equal(pressMassScale(10), 10);
  assert.equal(pressMassScale(1000, 'accel'), 1);
  const full = wallPressSpin(20, 0, 0, 60, ...LEFT, 0.5, 0.25, DT);
  const heavy = wallPressSpin(20, 0, 0, 60, ...LEFT, 0.5, 0.25, DT, 0.1);
  assert.ok(Math.abs((20 - heavy) - (20 - full) * 0.1) < 1e-9, `${heavy} vs ${full}`);
});

test('Motor off: a heavy Ball pressed on a wall keeps its spin longer, a light one loses it sooner', () => {
  // Press 1/12 (5 px), mu 0.25, r 60: 16.7 rad/s^2 at Weight 100 for 0.5 s.
  const at = (weight, search = '') =>
    pressOnWall('collision-physical', 5, search, 0.5, { controlBallMass: weight }).spin;
  assert.ok(Math.abs(at(100) - (20 - 16.7 * 0.5)) < 0.3, `default unchanged: ${at(100)}`);
  assert.ok(Math.abs(at(1000) - (20 - 1.67 * 0.5)) < 0.1, `heavy: ${at(1000)}`);
  assert.ok(Math.abs(at(10)) < 1e-6, `light stops within 0.5 s: ${at(10)}`);
  // `?wallpress=accel`: every Weight as the default, as on 2026-12-04.
  assert.ok(Math.abs(at(1000, '?wallpress=accel') - at(100)) < 0.05, `accel: ${at(1000, '?wallpress=accel')}`);
});

test('Motor on: the sag at a wall does not depend on the Weight; with ?wallpress=accel it grows with it', () => {
  // Free speed 15 rad/s; press 1/30 (2 px), r 60, mu 0.25: the wall takes
  // 6.7 rad/s^2 at Weight 100 and the motor's time there is 0.33 s, so the
  // spin settles about 2.2 rad/s low. 25 s lets Weight 1000 (3.3 s) settle.
  const at = (weight, search = '') => pressOnWall('collision-physical', 2, search, 25, {
    controlBallMass: weight,
    ballSpinMotor: true,
    ballSpinDrive: 15,
  }).spin;
  const base = at(100);
  assert.ok(base > 12.5 && base < 13, `default sags about 2.2: ${base}`);
  assert.ok(Math.abs(at(1000) - base) < 0.1, `heavy sags the same: ${at(1000)} vs ${base}`);
  // Light Balls too: the motor and the wall are solved together, so a
  // motor time shorter than a step (Weight 10: 33 ms; 0.1: 0.3 ms) does not
  // make them fight (before, Weight 0.1 stalled at 0 and 1 sagged to 2).
  for (const weight of [10, 1, 0.1]) {
    assert.ok(Math.abs(at(weight) - base) < 0.05, `Weight ${weight} sags the same: ${at(weight)} vs ${base}`);
  }
  // Before: ten times the Weight, ten times the sag (22 rad/s: stalled).
  assert.ok(Math.abs(at(1000, '?wallpress=accel')) < 0.05, `accel stalls the heavy Ball: ${at(1000, '?wallpress=accel')}`);
});

test('the motor and a wall together: the exact settled spin, a stall, and the wall holding a rolling Ball', () => {
  const decel = wallPressDecel(60, 0.1 / 3, 0.25);
  assert.ok(Math.abs(decel - 6.667) < 1e-3, `${decel}`);
  // Settles at free - decel x time, however short the motor's time.
  for (const time of [1, 0.25, 0.001]) {
    let spin = 0;
    for (let i = 0; i < 4000; i += 1) {
      spin = motorWallStep(spin, 15, time, decel, 0, DT);
    }
    // From rest the motor pulls past the wall's grip and settles.
    assert.ok(Math.abs(spin - (15 - decel * time)) < 1e-6, `time ${time}: ${spin}`);
  }
  // A grip stronger than the motor (decel x time 20 > free 15): the Ball
  // stops at rolling and stays.
  assert.equal(motorWallStep(10, 15, 3, decel, 0, DT) < 10, true);
  let stalled = 10;
  for (let i = 0; i < 2000; i += 1) {
    stalled = motorWallStep(stalled, 15, 3, decel, 0, DT);
  }
  assert.equal(stalled, 0);
  // Either way round.
  assert.ok(Math.abs(motorWallStep(-12, -15, 0.25, decel, 0, DT) + motorWallStep(12, 15, 0.25, decel, 0, DT)) < 1e-12);
});

// `Spin Lab`'s `Press strength` (spec `Follow-up proposed: tune the press
// strength in Spin Lab`): a factor on the press, 1 in the main app.
test('Press strength: round steps, 1x by default, clamped', () => {
  assert.equal(DEFAULT_SETTINGS.wallPressStrength, 1);
  assert.equal(PRESS_STRENGTHS[sliderFromPressStrength(1)], 1);
  for (let step = 0; step < PRESS_STRENGTHS.length; step += 1) {
    assert.equal(sliderFromPressStrength(pressStrengthFromSlider(step)), step);
  }
  assert.equal(pressStrengthFromSlider(99), 10);
  assert.equal(clampPressStrength(40), 10);
  assert.equal(clampPressStrength(0.1), 0.5);
  assert.equal(clampPressStrength(Number.NaN), 1);
  assert.equal(formatPressStrength(3), '3x');
  assert.equal(formatPressStrength(0.75), '0.75x');
  // Not stored in presets.
  assert.equal('wallPressStrength' in normalizePresetSettings({ wallPressStrength: 3 }), false);
});

test('Press strength scales the stop with Motor off and the sag with Motor on', () => {
  // Motor off, press 1/12 (5 px), mu 0.25, r 60: 16.7 rad/s^2 at 1x.
  const off = (strength) => pressOnWall('collision-physical', 5, '', 0.5, { wallPressStrength: strength }).spin;
  assert.ok(Math.abs(off(1) - (20 - 16.7 * 0.5)) < 0.3, `1x unchanged: ${off(1)}`);
  assert.ok(Math.abs(off(0.5) - (20 - 16.7 * 0.5 * 0.5)) < 0.3, `0.5x: ${off(0.5)}`);
  // Motor on, press 1/30 (2 px): sag 2.2 rad/s at 1x, three times that at
  // 3x, at any Weight.
  const on = (strength, weight = 100) => pressOnWall('collision-physical', 2, '', 25, {
    controlBallMass: weight,
    ballSpinMotor: true,
    ballSpinDrive: 15,
    wallPressStrength: strength,
  }).spin;
  const sag1 = 15 - on(1);
  const sag3 = 15 - on(3);
  assert.ok(Math.abs(sag3 - 3 * sag1) < 0.1, `3x sags three times: ${sag3} vs ${sag1}`);
  assert.ok(Math.abs(15 - on(3, 1000) - sag3) < 0.1, `heavy too: ${15 - on(3, 1000)}`);
});
