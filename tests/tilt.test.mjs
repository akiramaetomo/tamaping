import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier2d-compat';

import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { normalizePresetSettings } from '../.test-build/sim/presets.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';
import {
  IOS_AXIS_SIGN,
  TILT_GRAVITY_FILTER_SECONDS,
  TILT_ONE_G,
  deadZoneShare,
  lowPassGravity,
  screenGravity,
  tiltAcceleration,
  tiltAngleDegrees,
  tiltShare,
} from '../.test-build/sim/tilt.js';
import { tiltLines } from '../.test-build/app/debugPanel.js';
import {
  formatTiltStrength,
  sliderFromTiltStrength,
  tiltStrengthFromSlider,
} from '../.test-build/app/settingScales.js';

await RAPIER.init();

const DT = 1 / 60;
const ENGINES = ['collision-physical', 'independence-overlapping'];

test('Tilt: off pulls nothing; Fixed pulls straight down, 1.00G is TILT_ONE_G', () => {
  assert.equal(tiltAcceleration({ tiltMode: 'off', tiltStrength: 1 }), null);
  assert.deepEqual(tiltAcceleration({ tiltMode: 'fixed', tiltStrength: 1 }), { x: 0, y: TILT_ONE_G });
  assert.deepEqual(tiltAcceleration({ tiltMode: 'fixed', tiltStrength: 0.1 }), { x: 0, y: TILT_ONE_G * 0.1 });
  assert.equal(DEFAULT_SETTINGS.tiltMode, 'off');
});

test('Tilt strength: a log slider from 0.01G to 10G, shown as G', () => {
  assert.ok(Math.abs(tiltStrengthFromSlider(0) - 0.01) < 1e-9);
  assert.ok(Math.abs(tiltStrengthFromSlider(1000) - 10) < 1e-9);
  assert.ok(Math.abs(tiltStrengthFromSlider(sliderFromTiltStrength(0.1)) - 0.1) < 1e-3);
  assert.equal(formatTiltStrength(0.1), '0.10G');
  assert.equal(formatTiltStrength(10), '10.0G');
  // The real table's tilt: 0.10G is about 5.7°, none above 1.00G.
  assert.ok(Math.abs(tiltAngleDegrees(0.1) - 5.739) < 0.01);
  assert.equal(tiltAngleDegrees(1.5), null);
});

test('presets: older presets load Tilt off; values are kept in range', () => {
  const old = normalizePresetSettings({ gravityMode: 'gravity' });
  assert.equal(old.tiltMode, 'off');
  assert.equal(old.tiltStrength, DEFAULT_SETTINGS.tiltStrength);
  const kept = normalizePresetSettings({ tiltMode: 'fixed', tiltStrength: 2.5 });
  assert.equal(kept.tiltMode, 'fixed');
  assert.equal(kept.tiltStrength, 2.5);
  const wrong = normalizePresetSettings({ tiltMode: 'sideways', tiltStrength: 500 });
  assert.equal(wrong.tiltMode, 'off');
  assert.equal(wrong.tiltStrength, 10);
});

test('overlay: a tilt line only while on', () => {
  assert.deepEqual(tiltLines({ mode: 'off', strength: 1 }), []);
  assert.deepEqual(tiltLines({ mode: 'fixed', strength: 0.1 }), ['tilt=fixed g=0.10 dir=90 angle=5.7']);
  assert.deepEqual(tiltLines({ mode: 'fixed', strength: 2 }), ['tilt=fixed g=2.00 dir=90']);
});

// One dot in the middle, the Ball far to the side, no damping: after half a
// second each has gained `a × t` downward, whatever its mass.
function fall(engine, over = {}, hold = false) {
  const world = new DotpingPhysicsWorld(RAPIER, 800, 2000, {
    ...DEFAULT_SETTINGS,
    collisionMode: engine,
    particleCount: 1,
    particleRadius: 10,
    particleLinearDamping: 0,
    controlBallLinearDamping: 0,
    tiltMode: 'fixed',
    tiltStrength: 0.1,
    ...over,
  });
  world.particles[0].setTranslation({ x: 200, y: 200 }, true);
  world.particles[0].setLinvel({ x: 0, y: 0 }, true);
  world.controlBall.setTranslation({ x: 600, y: 200 }, true);
  world.controlBall.setLinvel({ x: 0, y: 0 }, true);
  if (hold) {
    world.setPointer(true, 600, 200);
  }
  for (let step = 0; step < 30; step += 1) {
    world.step(DT);
  }
  const snapshot = world.snapshot();
  return { dot: snapshot.particles[0], ball: snapshot.controlBall };
}

for (const engine of ENGINES) {
  test(`${engine}: a light and a heavy dot, and the released Ball, fall alike`, () => {
    const expected = TILT_ONE_G * 0.1 * 30 * DT;
    for (const [dotWeight, ballWeight] of [[0.01, 0.1], [100, 1000]]) {
      const { dot, ball } = fall(engine, { particleMass: dotWeight, controlBallMass: ballWeight });
      assert.ok(Math.abs(dot.vy - expected) / expected < 0.02, `dot ${dotWeight}: ${dot.vy} ${expected}`);
      assert.ok(Math.abs(dot.vx) < 1e-6, `${dot.vx}`);
      assert.ok(Math.abs(ball.vy - expected) / expected < 0.02, `ball ${ballWeight}: ${ball.vy} ${expected}`);
    }
  });

  test(`${engine}: a held Ball does not fall; the dots still do`, () => {
    const { dot, ball } = fall(engine, {}, true);
    assert.ok(Math.abs(ball.y - 200) < 0.5, `${ball.y}`);
    assert.ok(dot.vy > 100, `${dot.vy}`);
  });

  test(`${engine}: Tilt off gives the same world as a setting without the keys`, () => {
    const run = (drop) => {
      const settings = {
        ...DEFAULT_SETTINGS,
        collisionMode: engine,
        particleCount: 30,
        tiltMode: 'off',
        tiltStrength: 3,
      };
      if (drop) {
        delete settings.tiltMode;
        delete settings.tiltStrength;
      }
      const world = new DotpingPhysicsWorld(RAPIER, 800, 600, settings);
      world.particles.forEach((dot, index) => {
        dot.setTranslation({ x: 30 + index * 24, y: 300 }, true);
        dot.setLinvel({ x: index % 2 ? 200 : -200, y: 50 }, true);
      });
      world.controlBall.setTranslation({ x: 400, y: 300 }, true);
      world.controlBall.setLinvel({ x: 300, y: 0 }, true);
      for (let step = 0; step < 120; step += 1) {
        world.step(DT);
      }
      return world.snapshot().particles.map((dot) => [dot.x, dot.y, dot.vx, dot.vy]);
    };
    assert.deepEqual(run(false), run(true));
  });
}

// Stage 2, `Device` (2026-12-13).

const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;
const G = 9.81;
const deg = (d) => (d * Math.PI) / 180;
// The raw reading (W3C axes) of a portrait device whose top is raised by
// `angle` degrees: gravity pulls toward its bottom.
const portraitTilt = (angle) => ({ x: 0, y: G * Math.sin(deg(angle)), z: G * Math.cos(deg(angle)) });

test('Device: screen axes; portrait upright pulls straight down; the four screen turns', () => {
  const upright = screenGravity(portraitTilt(90), 0);
  assert.ok(close(upright.x, 0) && close(upright.y, G));
  // Right side lowered: gravity toward the device's right, so the reading
  // (its reaction) is negative in x.
  const rightDown = screenGravity({ x: -G, y: 0, z: 0 }, 0);
  assert.ok(close(rightDown.x, G) && close(rightDown.y, 0));
  // The screen turned 90° counterclockwise (device top to the left): the
  // device's top, lowered, is the screen's left.
  const topLowered = { x: 0, y: -G, z: 0 };
  const at90 = screenGravity(topLowered, 90);
  assert.ok(close(at90.x, -G) && close(at90.y, 0), JSON.stringify(at90));
  const at180 = screenGravity(topLowered, 180);
  assert.ok(close(at180.x, 0) && close(at180.y, G), JSON.stringify(at180));
  const at270 = screenGravity(topLowered, 270);
  assert.ok(close(at270.x, G) && close(at270.y, 0), JSON.stringify(at270));
});

test('Device: the iPad (2026-12-13): upright portrait reads y = -9.8; with the iOS sign it pulls down', () => {
  const ipadUpright = { x: 0, y: -G, z: 0 };
  const fixed = screenGravity(ipadUpright, 0, IOS_AXIS_SIGN);
  assert.ok(close(fixed.x, 0) && close(fixed.y, G), JSON.stringify(fixed));
  // The fault seen: the W3C sign and the reported angle 90 pulled left.
  const fault = screenGravity(ipadUpright, 90);
  assert.ok(close(fault.x, -G) && close(fault.y, 0), JSON.stringify(fault));
  // Lying face up reads z = -9.8 on iOS: flat, no share.
  assert.ok(close(tiltShare(screenGravity({ x: 0, y: 0, z: -G }, 0, IOS_AXIS_SIGN)).share, 0));
});

test('Device: the share is the sine of the tilt, with its direction', () => {
  for (const angle of [0, 3, 30, 90]) {
    const tilt = tiltShare(screenGravity(portraitTilt(angle)));
    assert.ok(close(tilt.share, Math.sin(deg(angle)), 1e-12), `${angle}`);
  }
  assert.ok(close(tiltShare(screenGravity(portraitTilt(30))).direction, 90));
  assert.equal(tiltShare(null), null);
  assert.equal(tiltShare({ x: 0, y: 0, z: 0 }), null);
});

test('Dead zone: nothing inside, no jump at the edge, upright still 1, 0° is the identity', () => {
  const edge = Math.sin(deg(3));
  assert.equal(deadZoneShare(edge * 0.99, 3), 0);
  assert.equal(deadZoneShare(edge, 3), 0);
  assert.ok(deadZoneShare(edge + 1e-6, 3) < 1e-5);
  assert.ok(close(deadZoneShare(1, 3), 1));
  assert.ok(close(deadZoneShare(1, 10), 1));
  for (const share of [0, 0.01, 0.3, 1]) {
    assert.ok(close(deadZoneShare(share, 0), share));
  }
  // Grows steadily: halfway between the edge and upright gives one half.
  assert.ok(close(deadZoneShare((edge + 1) / 2, 3), 0.5));
});

test('Device pull: factor times the share after the zone, direction kept; none without a reading', () => {
  const settings = { tiltMode: 'device', tiltStrength: 2, tiltDeadZone: 3 };
  assert.equal(tiltAcceleration(settings, null), null);
  // Lying flat, or tilted 2°: inside the zone, no pull at all.
  assert.equal(tiltAcceleration(settings, screenGravity(portraitTilt(0))), null);
  assert.equal(tiltAcceleration(settings, screenGravity(portraitTilt(2))), null);
  // Upright: the factor times 1G, straight down.
  const up = tiltAcceleration(settings, screenGravity(portraitTilt(90)));
  assert.ok(close(up.x, 0, 1e-6) && close(up.y, 2 * TILT_ONE_G, 1e-6), JSON.stringify(up));
  // Tilted diagonally: the pull keeps the direction of the tilt.
  const diag = tiltAcceleration(settings, { x: 3, y: 4, z: 8 });
  assert.ok(close(Math.atan2(diag.y, diag.x), Math.atan2(4, 3), 1e-12));
  const expected = deadZoneShare(5 / Math.hypot(5, 8), 3) * 2 * TILT_ONE_G;
  assert.ok(close(Math.hypot(diag.x, diag.y), expected, 1e-6));
  // `Fixed` ignores the sensor.
  assert.deepEqual(tiltAcceleration({ ...settings, tiltMode: 'fixed' }, { x: 9, y: 0, z: 0 }), { x: 0, y: 2 * TILT_ONE_G });
});

test('Device filter: after one time constant 63 % of a step, whatever the sensor rate', () => {
  for (const rate of [40, 60, 100]) {
    let value = { x: 0, y: 0, z: 0 };
    const target = { x: 1, y: 2, z: -3 };
    const steps = Math.round(TILT_GRAVITY_FILTER_SECONDS * rate);
    for (let i = 0; i < steps; i += 1) {
      value = lowPassGravity(value, target, 1 / rate);
    }
    assert.ok(close(value.x, 1 - Math.exp(-1), 1e-9), `${rate}: ${value.x}`);
    assert.ok(close(value.z, -3 * (1 - Math.exp(-1)), 1e-9));
  }
  assert.deepEqual(lowPassGravity(null, { x: 1, y: 2, z: 3 }, 1 / 60), { x: 1, y: 2, z: 3 });
});

test('presets: Device and the Dead zone are stored; older presets load 3°', () => {
  const old = normalizePresetSettings({ tiltMode: 'fixed' });
  assert.equal(old.tiltDeadZone, 3);
  assert.equal(DEFAULT_SETTINGS.tiltDeadZone, 3);
  const kept = normalizePresetSettings({ tiltMode: 'device', tiltDeadZone: 7 });
  assert.equal(kept.tiltMode, 'device');
  assert.equal(kept.tiltDeadZone, 7);
  assert.equal(normalizePresetSettings({ tiltDeadZone: 50 }).tiltDeadZone, 10);
});

test('overlay: Device names the factor, the zone, the share, the direction, the sensor and the raw reading', () => {
  assert.deepEqual(
    tiltLines({ mode: 'device', strength: 1, deadZone: 3, sensor: 'none', gravity: null, raw: null }),
    ['tilt=device g=1.00 dead=3 share=- dir=- sensor=none'],
  );
  const raw = portraitTilt(90);
  assert.deepEqual(
    tiltLines({ mode: 'device', strength: 0.5, deadZone: 0, sensor: 'live', gravity: screenGravity(raw), raw, screenAngle: 0, axisSign: 1 }),
    ['tilt=device g=0.50 dead=0 share=1.00 dir=90 sensor=live', 'sensor_g=0.0,9.8,0.0 screen=0 sign=1'],
  );
});

for (const engine of ENGINES) {
  test(`${engine}: Device moves a dot along the sensor's tilt; flat inside the zone, nothing moves`, () => {
    const run = (gravity, over = {}) => {
      const world = new DotpingPhysicsWorld(RAPIER, 800, 2000, {
        ...DEFAULT_SETTINGS,
        collisionMode: engine,
        particleCount: 1,
        particleRadius: 10,
        particleLinearDamping: 0,
        controlBallLinearDamping: 0,
        tiltMode: 'device',
        tiltStrength: 1,
        tiltDeadZone: 3,
        ...over,
      });
      world.particles[0].setTranslation({ x: 200, y: 600 }, true);
      world.particles[0].setLinvel({ x: 0, y: 0 }, true);
      world.controlBall.setTranslation({ x: 600, y: 1600 }, true);
      world.controlBall.setLinvel({ x: 0, y: 0 }, true);
      world.setDeviceGravity(gravity);
      for (let step = 0; step < 30; step += 1) {
        world.step(DT);
      }
      return world.snapshot().particles[0];
    };
    const flat = run(screenGravity(portraitTilt(2)));
    assert.equal(flat.vx, 0);
    assert.equal(flat.vy, 0);
    const none = run(null);
    assert.equal(none.vy, 0);
    // Right side lowered 30°: the dot slides right.
    const side = run(screenGravity({ x: -G * Math.sin(deg(30)), y: 0, z: G * Math.cos(deg(30)) }));
    const expected = deadZoneShare(0.5, 3) * TILT_ONE_G * 30 * DT;
    assert.ok(Math.abs(side.vx - expected) / expected < 0.02, `${side.vx} ${expected}`);
    assert.ok(Math.abs(side.vy) < 1e-6);
  });
}
