// `Turn time`: which way a body faces as a quantity of its own, easing toward
// the direction it moves in instead of jumping there at a bounce. Alone it is
// a look; `Keel` lets the facing bend the path. Spec: `Turn time` and
// `Proposed: Keel`.

// Signed smallest turn from one heading to the next, in (-pi, pi].
export function headingDelta(from: number, to: number) {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) {
    delta -= Math.PI * 2;
  } else if (delta <= -Math.PI) {
    delta += Math.PI * 2;
  }
  return delta;
}

// A critically damped spring is within 5% of its goal after this many time
// constants, so `Turn time` is about what a half turn takes.
const SETTLE = 4.74;
// Nearer than this to facing backwards (radians from the goal), a body that
// is already turning goes on the same way round: the goal's noise would
// otherwise send it back and forth.
const KEEP_SIDE = Math.PI * 0.75;

export class Facing {
  private rate = 0;
  constructor(public angle: number) {}

  // One frame toward `goal`. Exact for any step, so the frame rate does not
  // change the turn. `turnTime` 0: faces the goal at once.
  update(goal: number, turnTime: number, seconds: number) {
    if (!(turnTime > 0)) {
      this.rate = 0;
      this.angle = goal;
      return goal;
    }
    let left = headingDelta(this.angle, goal);
    if (Math.abs(left) > KEEP_SIDE && left * this.rate < 0) {
      left += Math.sign(this.rate) * Math.PI * 2;
    }
    const stiffness = SETTLE / turnTime;
    const pull = this.rate - stiffness * left;
    const decay = Math.exp(-stiffness * seconds);
    const nextLeft = (left - pull * seconds) * decay;
    this.rate = (this.rate - stiffness * pull * seconds) * decay;
    this.angle = headingDelta(0, this.angle + left - nextLeft);
    return this.angle;
  }
}

// Slower than this (px/s) a body has no way of motion worth facing.
export const FACING_MIN_SPEED = 5;

// `Keel`: the body resists slipping sideways, as a hull or a fish's flank
// does, so its path bends toward where it faces. The lift of a flat plate
// goes with sin x cos of the slip angle, so nothing acts at a right angle;
// further round, moving tail first, it is left out. Only the direction
// changes: the velocity is turned, by at most `keel` / 2 radians a second.
export function keelVelocity(
  velocity: { x: number; y: number },
  facing: number,
  keel: number,
  dt: number,
): { x: number; y: number } {
  const noseX = Math.cos(facing);
  const noseY = Math.sin(facing);
  const along = velocity.x * noseX + velocity.y * noseY;
  if (!(along > 0)) {
    return velocity;
  }
  const across = velocity.y * noseX - velocity.x * noseY;
  const speed = Math.hypot(along, across);
  // The exact step of d(slip)/dt = -keel sin(slip) cos(slip): the tangent of
  // the slip angle decays, so no step can pass the nose.
  const tangent = (across / along) * Math.exp(-keel * dt);
  const ahead = speed / Math.hypot(1, tangent);
  const aside = ahead * tangent;
  return { x: ahead * noseX - aside * noseY, y: ahead * noseY + aside * noseX };
}
