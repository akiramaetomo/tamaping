import test from 'node:test';
import assert from 'node:assert/strict';

import RAPIER from '@dimforge/rapier2d-compat';

import {
  DEFAULT_LAB_CHOICE,
  LAB_SPIN_DRIVE_MAX,
  LAB_WALL_FRICTION,
  LAB_WEIGHTS,
  labChoiceFromUrl,
  labSettings,
  wallPressLine,
  labBallLine,
  LAB_DIFFERENCES,
  labDifferences,
  labDifferenceLine,
} from '../.test-build/spinLab/labSettings.js';
import { SPIN_SCENE_SETTINGS } from '../.test-build/app/urlSettings.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';

await RAPIER.init();

// `Spin Lab` (spec `The main app and Spin Lab`).

test('Spin Lab starts with Spin & Flick, Grip, 3 dots, Swerve, wall friction and sound', () => {
  assert.deepEqual(labChoiceFromUrl(''), DEFAULT_LAB_CHOICE);
  assert.deepEqual(DEFAULT_LAB_CHOICE.mode, { input: 'spinFlick', turnBy: 'grip' });
  const settings = labSettings(DEFAULT_LAB_CHOICE);
  // The main app's spin scene, with a few large dots.
  for (const [key, value] of Object.entries(SPIN_SCENE_SETTINGS)) {
    if (!['ballSpinByHand', 'particleCount', 'particleRadius', 'controlBallRadius', 'ballSpinDamping'].includes(key)) {
      assert.equal(settings[key], value, key);
    }
  }
  assert.equal(settings.particleCount, 3);
  assert.equal(settings.particleRadius, 20);
  // Twice the spin scene's Ball, and no hidden spin damping (2026-12-05).
  assert.equal(settings.controlBallRadius, 120);
  assert.equal(settings.ballSpinDamping, 0);
  assert.equal(settings.ballSwerve, true);
  assert.equal(settings.wallFriction, LAB_WALL_FRICTION);
  assert.equal(settings.soundEnabled, true);
  assert.equal(settings.debug, true);
  // The way is the lab's, not the setting.
  assert.equal(settings.ballSpinByHand, false);
});

test('the URL sets the way and the dots; unknown values keep the default', () => {
  const twist = labChoiceFromUrl('?input=twist&turn=rub&dots=5');
  assert.deepEqual(twist.mode, { input: 'twist', turnBy: 'rub' });
  assert.equal(twist.dots, 5);
  assert.equal(labChoiceFromUrl('?input=flick').mode.input, 'spinFlick');
  assert.equal(labChoiceFromUrl('?input=pivot').mode.input, 'pivot');
  assert.equal(labChoiceFromUrl('?dots=0').dots, 0);
  const bad = labChoiceFromUrl('?input=spin&turn=x&dots=9');
  assert.deepEqual(bad, DEFAULT_LAB_CHOICE);
  assert.equal(labChoiceFromUrl('?dots=2.5').dots, 3);
  assert.equal(labChoiceFromUrl('?dots=').dots, 3);
});

test('the switches turn off one thing each; the drive is clamped to the motor range', () => {
  const off = labSettings({ ...DEFAULT_LAB_CHOICE, swerve: false, wallFriction: false, sound: false, drive: 99 });
  assert.equal(off.ballSwerve, false);
  assert.equal(off.wallFriction, 0);
  assert.equal(off.soundEnabled, false);
  assert.equal(off.ballSpinDrive, 99);
  assert.equal(off.ballSpinMotor, false, 'Motor starts off');
  assert.equal(labSettings({ ...DEFAULT_LAB_CHOICE, motor: true }).ballSpinMotor, true);
  const on = labSettings(DEFAULT_LAB_CHOICE);
  for (const key of Object.keys(on)) {
    if (!['ballSwerve', 'wallFriction', 'soundEnabled', 'ballSpinDrive'].includes(key)) {
      assert.deepEqual(off[key], on[key], key);
    }
  }
});

test('a world built from the lab scene takes the lab’s way and its dots', () => {
  const choice = labChoiceFromUrl('?input=twist&turn=rub&dots=4');
  const world = new DotpingPhysicsWorld(RAPIER, 390, 844, labSettings(choice));
  world.setHandSpinMode(choice.mode);
  assert.equal(world.particleCount, 4);
  assert.deepEqual(world.handSpinMode, { input: 'twist', turnBy: 'rub' });
  const centre = world.snapshot().controlBall;
  world.setPointer(true, centre.x, centre.y);
  world.step(1 / 60);
  assert.ok(world.snapshot().gripRing, 'a two-finger way shows the grip ring');
});

test('the lab starts with whirr and the agreed tone; the URL sets the spin sound', () => {
  assert.deepEqual(DEFAULT_LAB_CHOICE.spinSound,
    { choice: 'whirr', marks: 120, wave1: 'sawtooth', wave2: 'square', ratio: 1.25, mix: 0.5, volume: 1,
      retrigger: false, pegs: 4, attackMs: 5, releaseMs: 300 });
  const hum = labChoiceFromUrl('?spinsound=hum&wave1=triangle&wave2=sine&ratio=1.5&mix=0.2');
  assert.deepEqual(hum.spinSound,
    { choice: 'hum', marks: 60, wave1: 'triangle', wave2: 'sine', ratio: 1.5, mix: 0.2, volume: 1,
      retrigger: false, pegs: 4, attackMs: 5, releaseMs: 300 });
  // `?n=` sets N and names it.
  assert.deepEqual(
    [labChoiceFromUrl('?n=7').spinSound.choice, labChoiceFromUrl('?n=7').spinSound.marks], ['custom', 7]);
  assert.equal(labChoiceFromUrl('?n=360').spinSound.choice, 'whistle');
  assert.equal(labChoiceFromUrl('?n=5000').spinSound.marks, 720);
  assert.deepEqual(
    [labChoiceFromUrl('?spinsound=off&n=7').spinSound.choice, labChoiceFromUrl('?spinsound=off&n=7').spinSound.marks],
    ['off', 7]);
  assert.equal(labChoiceFromUrl('?spinsound=off').spinSound.choice, 'off');
  // Out of range is held; unknown keeps the start.
  const wild = labChoiceFromUrl('?spinsound=roar&wave1=noise&ratio=9&mix=3');
  assert.deepEqual(wild.spinSound, { ...DEFAULT_LAB_CHOICE.spinSound, ratio: 4, mix: 1 });
  assert.equal(labChoiceFromUrl('?ratio=&mix=x').spinSound.ratio, 1.25);
  // The spin sound changes no setting of the scene.
  assert.deepEqual(labSettings(hum), labSettings(DEFAULT_LAB_CHOICE));
});

test('the Lab drives to 1000 rpm and offers Weights', () => {
  assert.equal(labSettings({ ...DEFAULT_LAB_CHOICE, drive: 999 }).ballSpinDrive, LAB_SPIN_DRIVE_MAX);
  near1000(LAB_SPIN_DRIVE_MAX);
  assert.equal(labSettings(DEFAULT_LAB_CHOICE).controlBallMass, 100);
  assert.equal(labSettings(labChoiceFromUrl('?weight=1000')).controlBallMass, 1000);
  assert.equal(labChoiceFromUrl('?weight=55').weight, 100);
  assert.deepEqual([...LAB_WEIGHTS], [10, 30, 100, 300, 1000]);
});

test('the Lab takes Torque from the URL, held in 0.1x to 10x', () => {
  assert.equal(DEFAULT_LAB_CHOICE.torque, 1);
  assert.equal(labSettings(DEFAULT_LAB_CHOICE).ballSpinTorque, 1);
  assert.equal(labSettings(labChoiceFromUrl('?torque=3')).ballSpinTorque, 3);
  assert.equal(labChoiceFromUrl('?torque=50').torque, 10);
  assert.equal(labChoiceFromUrl('?torque=0').torque, 0.1);
  assert.equal(labChoiceFromUrl('?torque=x').torque, 1);
  assert.equal(labChoiceFromUrl('?torque=').torque, 1);
});

function near1000(radPerSecond) {
  assert.ok(Math.abs((radPerSecond * 60) / (2 * Math.PI) - 1000) < 1e-9);
}

test('the lab presses on walls unless ?wallpress=off; the overlay says how hard', () => {
  assert.equal(labSettings(DEFAULT_LAB_CHOICE).wallPress, 'on');
  const off = labChoiceFromUrl('?wallpress=off');
  assert.equal(off.wallPress, 'off');
  assert.equal(labSettings(off).wallPress, 'off');
  assert.equal(labChoiceFromUrl('?wallpress=maybe').wallPress, 'on');
  assert.equal(wallPressLine('on', 0.4237), 'wall_press=0.42 x1');
  assert.equal(wallPressLine('off', 0.9), 'wall_press=off');
  assert.equal(labChoiceFromUrl('?wallpress=accel').wallPress, 'accel');
  assert.equal(wallPressLine('accel', 0.4237), 'wall_press=0.42 x1 accel');
  // `Press strength` (`?press=`): a factor the main app never sets.
  assert.equal(DEFAULT_LAB_CHOICE.pressStrength, 1);
  assert.equal(labSettings(labChoiceFromUrl('?press=3')).wallPressStrength, 3);
  assert.equal(labChoiceFromUrl('?press=50').pressStrength, 10);
  assert.equal(labChoiceFromUrl('?press=abc').pressStrength, 1);
  assert.equal(wallPressLine('on', 0.4237, 2.5), 'wall_press=0.42 x2.5');
  // With the wall's grip, as the Lab's overlay shows it.
  assert.equal(wallPressLine('accel', 0.4237, 1, 0.25), 'wall_press=0.42 x1 accel grip=0.250');
});

test('the Lab shows its Ball: Size and Spin damping from the bar or the URL, on the overlay', () => {
  const choice = labChoiceFromUrl('?radius=60&spindamp=0.5&weight=1000');
  assert.equal(choice.radius, 60);
  assert.equal(choice.spinDamping, 0.5);
  const settings = labSettings(choice);
  assert.equal(settings.controlBallRadius, 60);
  assert.equal(settings.ballSpinDamping, 0.5);
  assert.equal(labBallLine(choice), 'ball_radius=60 weight=1000 spin_damping=0.5');
  assert.equal(labBallLine(DEFAULT_LAB_CHOICE), 'ball_radius=120 weight=100 spin_damping=0');
  // Unknown values keep the start.
  const bad = labChoiceFromUrl('?radius=90&spindamp=0.3');
  assert.equal(bad.radius, 120);
  assert.equal(bad.spinDamping, 0);
});

// Every difference from the main app's spin scene is named in
// `LAB_DIFFERENCES` (audit G3, 2026-12-07): a new one cannot stay silent.
test("Spin Lab differs from the app's spin scene only in the listed settings", () => {
  const choices = [
    DEFAULT_LAB_CHOICE,
    labChoiceFromUrl('?weight=1000&torque=10&radius=60&spindamp=1&press=10&wallpress=accel&skin=strobe&spinblur=off&dots=0'),
    labChoiceFromUrl('?weight=10&torque=0.1&wallpress=off&skin=swirl&dots=5'),
    { ...DEFAULT_LAB_CHOICE, motor: true, drive: 999, swerve: false, wallFriction: false, sound: false },
  ];
  for (const choice of choices) {
    for (const { key, lab, app } of labDifferences(choice)) {
      assert.ok(key in LAB_DIFFERENCES, `${key}: Lab ${lab}, app ${app}; add it to LAB_DIFFERENCES with its reason`);
    }
  }
  // The differences at the start, as the overlay names them.
  assert.deepEqual(labDifferences(DEFAULT_LAB_CHOICE).map(({ key }) => key).sort(), [
    'ballSpinByHand', 'ballSpinDamping', 'controlBallRadius', 'debug',
    'particleCount', 'particleRadius', 'wallFriction',
  ].sort());
  const line = labDifferenceLine(DEFAULT_LAB_CHOICE);
  assert.match(line, /^lab_vs_app /);
  assert.match(line, / controlBallRadius=120\/60/);
  assert.match(line, / ballSpinDamping=0\/0\.5/);
  assert.doesNotMatch(line, /debug=/);
});
