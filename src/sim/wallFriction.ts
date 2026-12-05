// Friction of a wall on a round body that bounces off it, for the TS engines
// (Rapier walls get the same from their collider friction). A solid disc of
// radius r: the wall's sideways (Coulomb) impulse acts at the contact point,
// so it changes both the body's speed along the wall and its spin. Pure code.
// See docs/tech/spin-and-curve-in-2d.md, "Spin at a Wall".
//
// Screen coordinates (x right, y down); positive spin turns clockwise on
// screen. `n` is the wall's normal pointing into the field, and the tangent
// is t = (-ny, nx). The contact point, at -r n from the centre, slides along
// the wall at s = v.t - r w. An impulse J along t (per unit mass) changes v.t
// by J and w by -2 J / r (inertia m r^2 / 2), so s changes by 3 J: sliding
// stops at J = -s / 3. Friction cannot exceed `friction` times the normal
// impulse, here the bounce's change of the normal speed.

import { DRIVE_REF_MASS } from './spinTurn';

export type WallFrictionResult = { vx: number; vy: number; angvel: number };

// `normalChange`: the size of the normal speed change of this bounce (px/s).
// `friction`: wall friction times the body's own friction (Rapier's
// Multiply rule).
export function wallFrictionBounce(
  vx: number,
  vy: number,
  angvel: number,
  radius: number,
  nx: number,
  ny: number,
  normalChange: number,
  friction: number,
): WallFrictionResult {
  if (friction <= 0 || normalChange <= 0 || radius <= 0) {
    return { vx, vy, angvel };
  }
  const tx = -ny;
  const ty = nx;
  const slide = vx * tx + vy * ty - radius * angvel;
  const limit = friction * normalChange;
  const impulse = Math.min(Math.max(-slide / 3, -limit), limit);
  return {
    vx: vx + impulse * tx,
    vy: vy + impulse * ty,
    angvel: angvel - (2 * impulse) / radius,
  };
}

// A held Ball pressed on a wall (spec `Proposed: a held Ball pressed on a
// wall`). The hand stops a held Ball at the wall, so no bounce happens and
// the press must come from the finger: `press` (0 to 1) is how far the
// finger goes past the wall, in Ball radii. The finger presses with a force
// (spec `Proposed: the finger presses a held Ball with a force, not an
// acceleration`): `PRESS_FULL_ACCEL` x press is the press per unit mass of
// a Ball of Weight `DRIVE_REF_MASS` (the default Weight, the motor's
// reference too), and a Ball of Weight m gets `DRIVE_REF_MASS / m` of it
// (`pressMassScale`). Friction is capped by `friction` x that press
// (Coulomb), so a light press slows the spin slowly and a hard one fast;
// the spin falls at a steady rate. 24000 since 2026-12-05: chosen by hand in
// `Spin Lab` with `Press strength` (3x the first value, 8000; spec
// `Follow-up proposed: tune the press strength in Spin Lab`).
export const PRESS_FULL_ACCEL = 24000;

// `Spin Lab`'s `Press strength` (`?press=`): a factor on
// `PRESS_FULL_ACCEL`, to find by hand how strong the press should be; the
// chosen value then becomes the constant (spec `Follow-up proposed: tune
// the press strength in Spin Lab`). Round steps, so the value is easy to
// name. The main app never shows it (1x).
export const PRESS_STRENGTHS = [0.5, 0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 8, 10] as const;
export const PRESS_STRENGTH_MIN = PRESS_STRENGTHS[0];
export const PRESS_STRENGTH_MAX = PRESS_STRENGTHS[PRESS_STRENGTHS.length - 1];

export function clampPressStrength(value: number) {
  return Number.isFinite(value) ? Math.min(Math.max(value, PRESS_STRENGTH_MIN), PRESS_STRENGTH_MAX) : 1;
}

// The slider step nearest to a strength.
export function sliderFromPressStrength(value: number) {
  let best = 0;
  PRESS_STRENGTHS.forEach((step, index) => {
    if (Math.abs(Math.log(step / value)) < Math.abs(Math.log(PRESS_STRENGTHS[best] / value))) {
      best = index;
    }
  });
  return best;
}

export function pressStrengthFromSlider(step: number) {
  return PRESS_STRENGTHS[Math.min(Math.max(Math.round(step), 0), PRESS_STRENGTHS.length - 1)];
}

// `3x`, `2.5x`, `0.75x`.
export function formatPressStrength(value: number) {
  return `${Number(value.toFixed(2))}x`;
}

// How much of the reference press a Ball of this Weight feels: the same
// force on more mass is less acceleration. `accel` (`?wallpress=accel`)
// keeps the press of 2026-12-04, the same acceleration for every Weight.
export function pressMassScale(mass: number, mode: 'on' | 'accel' = 'on') {
  return mode === 'accel' ? 1 : DRIVE_REF_MASS / Math.max(mass, 1e-6);
}

// The hand sets the held Ball's speed, so the wall turns only its spin: an
// impulse J along t changes w by -2 J / r, the sliding speed s = v.t - r w
// by 2 J, and sliding stops at J = -s / 2. A Ball moved along the wall
// while pressed is brought to roll (w = v.t / r). Returns the new spin.
export function wallPressSpin(
  angvel: number,
  vx: number,
  vy: number,
  radius: number,
  nx: number,
  ny: number,
  press: number,
  friction: number,
  dt: number,
  massScale = 1,
): number {
  if (friction <= 0 || press <= 0 || radius <= 0 || dt <= 0) {
    return angvel;
  }
  const slide = vx * -ny + vy * nx - radius * angvel;
  const limit = friction * PRESS_FULL_ACCEL * Math.min(press, 1) * massScale * dt;
  const impulse = Math.min(Math.max(-slide / 2, -limit), limit);
  return angvel - (2 * impulse) / radius;
}

// The spin the wall takes per second from a pressed Ball while it slides
// (the steady rate in `wallPressSpin`): `2 mu a press / r`.
export function wallPressDecel(radius: number, press: number, friction: number, massScale = 1): number {
  if (friction <= 0 || press <= 0 || radius <= 0) {
    return 0;
  }
  return (2 * friction * PRESS_FULL_ACCEL * Math.min(press, 1) * massScale) / radius;
}

// One step of the connected motor and a wall together, solved exactly
// (spec `Proposed: the finger presses a held Ball with a force`, follow-up).
// Taken one after the other, each in a whole step, they fight when the
// motor's time `time` is shorter than the step (a light or small Ball): the
// motor overshoots, the wall takes back a full step's worth, and the spin
// settles far too low, or at 0. Together: while the Ball slides on the wall
// the spin follows `dw/dt = (free - w) / time -+ decel` (the wall against the
// sliding), which heads for `free -+ decel x time` with the motor's time; it
// stops at `rolling` (the wall holds it there, by static friction) when the
// motor cannot pull past the wall's grip.
export function motorWallStep(
  angvel: number,
  free: number,
  time: number,
  decel: number,
  rolling: number,
  dt: number,
): number {
  const fade = Math.exp(-dt / Math.max(time, 1e-6));
  const reach = decel * Math.max(time, 1e-6);
  const toward = (target: number) => target + (angvel - target) * fade;
  const above = angvel > rolling || (angvel === rolling && free - rolling > reach);
  const below = angvel < rolling || (angvel === rolling && free - rolling < -reach);
  if (above) {
    return Math.max(toward(free - reach), rolling);
  }
  if (below) {
    return Math.min(toward(free + reach), rolling);
  }
  return rolling;
}
