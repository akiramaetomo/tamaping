import type { DotpingSettings } from './settings';

// `Spin set` (Spin card, 2026-12-13): one press readies everything a body
// needs to spin, which otherwise sits on four cards. It is an action, not a
// setting: nothing is stored, and afterwards each control is on its own
// again (One Control, One Behaviour). It only raises; a value the user has
// set higher is kept.
//
// - Both shapes' `Turn` to `Spin`, so the spin shows (the physics spins
//   either way; `Turn` is only how it is drawn).
// - `Spin by hand` on, so a second finger turns the held Ball.
// - `Friction` (Ball and dots alike) up to `SPIN_SET_FRICTION`, so contacts
//   between bodies start spins.
// - `Wall friction` up to `SPIN_SET_WALL_FRICTION`, so the walls start them.

// The Spin trial scene's friction (`SPIN_SCENE_SETTINGS`).
export const SPIN_SET_FRICTION = 0.5;
// First value; tuned after the user's hands-on check.
export const SPIN_SET_WALL_FRICTION = 0.5;

export type SpinSetPatch = Pick<
  DotpingSettings,
  | 'ballShapeTurn'
  | 'particleShapeTurn'
  | 'ballSpinByHand'
  | 'controlBallFriction'
  | 'particleFriction'
  | 'wallFriction'
>;

export function spinSetPatch(settings: DotpingSettings): SpinSetPatch {
  return {
    ballShapeTurn: 'spin',
    particleShapeTurn: 'spin',
    ballSpinByHand: true,
    controlBallFriction: raised(settings.controlBallFriction, SPIN_SET_FRICTION),
    particleFriction: raised(settings.particleFriction, SPIN_SET_FRICTION),
    wallFriction: raised(settings.wallFriction, SPIN_SET_WALL_FRICTION),
  };
}

// A non-finite value counts as unset and is raised.
function raised(value: number, floor: number) {
  return Number.isFinite(value) && value > floor ? value : floor;
}
