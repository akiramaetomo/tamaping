// Ball Gravity's constants, the `Gravity core` law (Mode card, 2026-12-02)
// and which shape and application are in use. Spec: `Proposed Gravity Core`
// and `Proposed: the Gravity model as preset settings`. Technique:
// docs/tech/gravitational-softening.md.

import type { DotpingSettings } from './settings';

// The Ball's pull per unit of `Gravity strength`: K / r², in px³/s².
export const CONTROL_GRAVITY_STRENGTH = 32_000_000;
// The cap on the pull per unit of `Gravity strength` (fade and full), px/s².
export const CONTROL_GRAVITY_MAX_ACCEL = 3_600;
// 94.3 px: a core this large never pulls harder than the fade's cap
// (K / R² = the cap), and a dot inside it feels a spring with ω₀Δt <= 1.03
// at Gravity 100 and 60 Hz (stable below 2). Smaller cores are allowed; the
// cap on the whole speed bounds them (spec, `Stability below 94 px`).
export const GRAVITY_CORE_STABLE_RADIUS = Math.sqrt(CONTROL_GRAVITY_STRENGTH / CONTROL_GRAVITY_MAX_ACCEL);
// `Core radius` for a preset that has none: the value above in whole px.
export const GRAVITY_CORE_RADIUS_DEFAULT = 94;

// The core is the Ball itself, as in the Earth, but never smaller than the
// `Core radius`: a smaller Ball pulls as if its mass were spread over a
// sphere of that radius. Collisions and drawing keep the Ball's own radius.
export function gravityCoreRadius(ballRadius: number, coreRadius: number) {
  return Math.max(ballRadius, coreRadius);
}

// The pull of a uniform sphere of radius `core` on a dot at `distance` from
// its centre: K r / max(r, core)³. One formula inside and outside. Outside
// it is the exact inverse square; inside it grows with the distance, like a
// spring, and is 0 at the centre without a flip of direction.
export function coreGravityAcceleration(distance: number, core: number, strength: number) {
  const s = Math.max(distance, core);
  return (CONTROL_GRAVITY_STRENGTH * strength * distance) / (s * s * s);
}

export type GravityShape = 'fade' | 'core' | 'full';

// The shape in use: the trial `?gc=full` wins; otherwise the Mode card's
// `Gravity core` chooses between the core and the fade (default).
export function gravityShape(
  settings: Pick<DotpingSettings, 'gravityContact' | 'gravityCore'>,
): GravityShape {
  if (settings.gravityContact === 'full') {
    return 'full';
  }
  return settings.gravityCore ? 'core' : 'fade';
}

// Whether the pull is given as a velocity change for every dot (with a cap
// on the whole speed), not as a force for dots touching something. The fade
// always is; the core is unless `?gapply=force`; `full` only with
// `?gapply=velocity`.
export function gravityAsVelocity(
  settings: Pick<DotpingSettings, 'gravityContact' | 'gravityCore' | 'gravityApply'>,
) {
  const shape = gravityShape(settings);
  if (shape === 'fade') {
    return true;
  }
  if (shape === 'core') {
    return settings.gravityApply !== 'force';
  }
  return settings.gravityApply === 'velocity';
}
