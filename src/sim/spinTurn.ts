// Ways to spin the Ball by hand, and its motor. Spec: `Proposed Ways to Spin
// the Ball (2026-12-03)`; technique: `docs/tech/spinning-by-hand.md`.
//
// Screen coordinates: +y is down, so a positive angle or spin is clockwise.
//
// - `Spin & Flick`: a second finger turns the held Ball about its centre;
//   the spin stays when it lifts, and the first finger throws.
// - `Twist`: two fingers move the Ball by their midpoint and turn it by the
//   angle of the line between them.
// - `Grip` turns the Ball with the finger (no slip); `Rub` drags its surface
//   (with slip), so the spin approaches the finger's turning rate.
// - `Spin drive`: a toy motor. Its torque is strongest at rest and falls in a
//   straight line to 0 at its free speed, like a battery motor; load slows
//   it and it pulls harder the slower it goes. `Motor` connects it: at 0 a
//   connected motor is shorted and brakes the spin; off, it is no load at
//   all (spec `Proposed: Spin drive as a connected motor`).

// The grip ring's least radius in CSS px (about two fingertips): a second
// finger counts only when it lands inside it.
export const GRIP_RING_RADIUS = 90;
// The finger's turning rate is the slope of its angle over this window (s).
export const TURN_RATE_WINDOW = 0.05;
// A change of the finger's angle below this (rad) is no new touch position
// (the held Ball's centre moves a hair under it each step).
export const TURN_STILL = 1e-4;
// `Rub`: how fast the spin approaches the finger's turning rate (1/s).
export const RUB_RATE = 8;
// `Spin drive`: the motor is a torque, so the time a free Ball takes to
// reach 63% of the free speed grows with its rotational inertia
// (1/2 x mass x radius^2): `DRIVE_TIME_REF` for the default Ball (Weight
// `DRIVE_REF_MASS`, radius `DRIVE_REF_RADIUS`), ten times longer at ten
// times the Weight (spec `First listening, and three follow-ups`, 3).
// `Torque` sets the motor's strength (its stall torque): the time is divided
// by it, so 10x spins a ten times heavier Ball up as fast as 1x the default
// one (spec `Proposed: a Torque control for the motor`).
export const DRIVE_TIME_REF = 0.25;
export const DRIVE_REF_MASS = 100;
export const DRIVE_REF_RADIUS = 52;

// The spin-up time (s) of a Ball of this mass and radius under a motor of
// this `Torque` (1 = the motor before the control).
export function driveTime(mass: number, radius: number, torque = 1) {
  const inertia = mass * radius * radius;
  return DRIVE_TIME_REF * inertia
    / (DRIVE_REF_MASS * DRIVE_REF_RADIUS * DRIVE_REF_RADIUS * Math.max(torque, 1e-6));
}

// `Torque` slider: logarithmic, TORQUE_MIN to TORQUE_MAX in
// TORQUE_SLIDER_MAX steps, 1x exactly at the middle step.
export const TORQUE_MIN = 0.1;
export const TORQUE_MAX = 10;
export const TORQUE_SLIDER_MAX = 40;

export function torqueFromSlider(step: number) {
  const t = Math.min(Math.max(step, 0), TORQUE_SLIDER_MAX) / TORQUE_SLIDER_MAX;
  const value = TORQUE_MIN * Math.pow(TORQUE_MAX / TORQUE_MIN, t);
  // Round off the float noise so the middle step reads (and stores) 1.
  return Number(value.toPrecision(6));
}

export function sliderFromTorque(torque: number) {
  const value = Math.min(Math.max(torque, TORQUE_MIN), TORQUE_MAX);
  return Math.round(TORQUE_SLIDER_MAX * Math.log(value / TORQUE_MIN) / Math.log(TORQUE_MAX / TORQUE_MIN));
}

// `1.00x` (the row greys while `Motor` is off).
export function formatTorque(torque: number) {
  return `${torque.toFixed(torque < 10 ? 2 : 1)}x`;
}

// Shortest signed angle from `from` to `to`, in (-pi, pi].
export function angleDelta(from: number, to: number) {
  let delta = (to - from) % (2 * Math.PI);
  if (delta > Math.PI) {
    delta -= 2 * Math.PI;
  } else if (delta <= -Math.PI) {
    delta += 2 * Math.PI;
  }
  return delta;
}

// One step of the connected toy motor: the spin after `dt`, with no other
// load. The motor's torque per inertia is (free - spin) / time, exact over
// the step (`time` from `driveTime`: a heavier Ball turns slower under the
// same torque): a drive part that grows with the voltage (free speed) and a
// braking part, -spin / time, the same at every voltage (the back-EMF
// through the winding). Above its free speed (spun faster by hand) it brakes,
// as a real motor does. At 0 only the braking part is left: the terminals
// are shorted. A disconnected motor (`Motor` off) is not stepped at all.
export function spinDriveStep(angvel: number, free: number, dt: number, time = DRIVE_TIME_REF) {
  return angvel + (free - angvel) * (1 - Math.exp(-dt / Math.max(time, 1e-6)));
}

// `Rub`: one step of the spin approaching the finger's turning rate.
export function rubStep(angvel: number, fingerRate: number, dt: number) {
  return angvel + (fingerRate - angvel) * (1 - Math.exp(-RUB_RATE * dt));
}

// `Grip`: the Ball turns at the finger's turning rate, plus what closes the
// gap to the finger's angle over `GRIP_CATCH_TIME`. Touch events do not come
// every step; closing the gap in one step would make the spin jump between 0
// and double, and the dots it touches would feel that.
export const GRIP_CATCH_TIME = 0.05;

export function gripAngvel(ballAngle: number, target: number, fingerRate: number) {
  return fingerRate + angleDelta(ballAngle, target) / GRIP_CATCH_TIME;
}

// The finger's angle over time, unwrapped, and its turning rate as the
// least-squares slope over the last `TURN_RATE_WINDOW`, so a jittery touch
// gives no spikes. A step without a new touch position adds no sample: touch
// events do not arrive every step, and repeating the last angle would make a
// staircase of it. Once no sample is left in the window (the finger stopped),
// the rate is 0.
export class TurnTracker {
  private times: number[] = [];
  private angles: number[] = [];

  constructor(time: number, angle: number) {
    this.times.push(time);
    this.angles.push(angle);
  }

  // The unwrapped angle after this step.
  push(time: number, angle: number) {
    const last = this.angles[this.angles.length - 1];
    const unwrapped = last + angleDelta(last, angle);
    if (Math.abs(unwrapped - last) > TURN_STILL) {
      this.times.push(time);
      this.angles.push(unwrapped);
    }
    // Older samples leave the window; the newest stays as the angle.
    while (this.times.length > 1 && time - this.times[0] > TURN_RATE_WINDOW + 1e-9) {
      this.times.shift();
      this.angles.shift();
    }
    return unwrapped;
  }

  get angle() {
    return this.angles[this.angles.length - 1];
  }

  rate() {
    const count = this.times.length;
    if (count < 2) {
      return 0;
    }
    let meanT = 0;
    let meanA = 0;
    for (let index = 0; index < count; index += 1) {
      meanT += this.times[index];
      meanA += this.angles[index];
    }
    meanT /= count;
    meanA /= count;
    let num = 0;
    let den = 0;
    for (let index = 0; index < count; index += 1) {
      const dt = this.times[index] - meanT;
      num += dt * (this.angles[index] - meanA);
      den += dt * dt;
    }
    return den > 0 ? num / den : 0;
  }
}

// The `Motor speed` slider (spec `Proposed: a shorter Motor speed scale up
// to 1000 rpm`): a few steps round the middle all read 0 (a detent, so 0 is
// easy to hit with a finger); after it the same seven steps in every factor
// of ten, `1, 2, 3, 4, 5, 6, 8` (6 kept on purpose: 60 rpm is one turn a
// second), from 1 rpm to 1000 rpm in both apps. Values are stored in rad/s.
export const SPIN_DRIVE_STEPS_PER_DECADE = [1, 2, 3, 4, 5, 6, 8] as const;
export const SPIN_DRIVE_STOPS_RPM = [
  ...[1, 10, 100].flatMap((decade) => SPIN_DRIVE_STEPS_PER_DECADE.map((step) => step * decade)),
  1000,
] as const;
// Slider steps -SPIN_DRIVE_DETENT to +SPIN_DRIVE_DETENT read as 0.
export const SPIN_DRIVE_DETENT = 2;
const RPM = (2 * Math.PI) / 60;
// The least speed, the first step after the detent (rad/s).
export const SPIN_DRIVE_MIN = SPIN_DRIVE_STOPS_RPM[0] * RPM;

export function rpmToRadPerSecond(rpm: number) {
  return rpm * RPM;
}

// The stops up to `max` (rad/s), in rad/s.
function driveStops(max: number) {
  return SPIN_DRIVE_STOPS_RPM.filter((rpm) => rpm * RPM <= max * (1 + 1e-9)).map((rpm) => rpm * RPM);
}

// The slider's end on each side for a range's end `max` (rad/s).
export function spinDriveSliderMax(max: number) {
  return SPIN_DRIVE_DETENT + driveStops(max).length;
}

export function spinDriveFromSlider(value: number, max: number) {
  const step = Math.round(Math.abs(value));
  if (step <= SPIN_DRIVE_DETENT) {
    return 0;
  }
  const stops = driveStops(max);
  return Math.sign(value) * stops[Math.min(step - SPIN_DRIVE_DETENT, stops.length) - 1];
}

// The nearest step (on a log scale); a stored value between two steps (a
// preset from before the round steps) shows at the nearer one.
export function sliderFromSpinDrive(drive: number, max: number) {
  if (drive === 0 || !Number.isFinite(drive)) {
    return 0;
  }
  const stops = driveStops(max);
  const magnitude = Math.abs(drive);
  let best = 0;
  for (let index = 1; index < stops.length; index += 1) {
    if (Math.abs(Math.log(magnitude / stops[index])) < Math.abs(Math.log(magnitude / stops[best]))) {
      best = index;
    }
  }
  return Math.sign(drive) * (SPIN_DRIVE_DETENT + 1 + best);
}

// The slider's value text (`Motor speed`): turns per minute, as a record
// player is rated, without the side: the `L 0 R` marks over the slider and
// its thumb tell it (spec `Proposed: a shorter Motor speed scale`). `0`: a
// connected motor brakes there.
// Whether the motor is on is the `Motor` toggle's to say: the main app greys
// the row, `Spin Lab` marks its text (spec `Proposed: the spin sound on by
// default, and tidier motor rows`).
export function formatSpinDrive(drive: number) {
  if (drive === 0) {
    return '0';
  }
  const rpm = Math.abs(drive) / RPM;
  // `1`, `720`; a stored speed below 10 rpm off the steps keeps one decimal
  // (`2.5`), without a trailing `.0`.
  const text = rpm < 10 ? String(Number(rpm.toFixed(1))) : String(Math.round(rpm));
  return `${text} rpm`;
}
