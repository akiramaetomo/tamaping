// `Weave` for the dots: each one looks ahead to where the others will be when
// they pass closest, and both of a pair steer a little aside; before a wall
// it turns like the Ball (`nextWallTurn`). Only directions change, never a
// speed. Spec: `Weave for the dots`.

import { nextWallTurn, type WallTurn } from './ballWeave';
import { headingDelta } from './facing';

// Every pair is looked at, so the work grows with the square of the count;
// and in a fuller field nobody has room to avoid (spec).
export const DOT_WEAVE_MAX_COUNT = 300;
// The room a pair keeps between their edges, in their mean radius.
const ROOM = 1;
// Seconds over which a turn builds up and fades, so paths have no corners.
const EASE = 0.08;
// Slower than this (px/s) a dot has no direction worth steering.
const MIN_SPEED = 5;
// How strongly one coming pass steers; at 1 only a centre hit right now
// would use the full turn rate.
const GAIN = 8;
// What a pass that only just enters the room counts, against a centre hit.
const GRAZE = 0.3;
// A dot that is turning is taken to go where it will head this much later
// (s). Without it, two that already make way go on swerving: more hits, and
// twice the changes of side.
const LEAD = 0.1;
// Two that move almost alike (px/s, squared) never meet; nothing to steer.
const ALIKE = 1;
// A direction that differs this much (radians) from the one last given came
// from a contact, which ends a turn at a wall.
const KNOCK = 0.2;

export class DotWeave {
  private turn = new Float64Array(0);
  private heading = new Float64Array(0);
  private walls: (WallTurn | null)[] = [];

  // Turns `vx`, `vy` in place by one step. `rate`: the sharpest turn (rad/s);
  // `sight`: how far ahead a dot looks (s).
  steer(
    count: number,
    x: Float64Array,
    y: Float64Array,
    vx: Float64Array,
    vy: Float64Array,
    radius: Float64Array,
    width: number,
    height: number,
    rate: number,
    sight: number,
    dt: number,
  ) {
    if (this.turn.length !== count) {
      this.turn = new Float64Array(count);
      this.heading = new Float64Array(count).fill(Number.NaN);
      this.walls = new Array(count).fill(null);
    }
    const aheadX = new Float64Array(count);
    const aheadY = new Float64Array(count);
    for (let i = 0; i < count; i += 1) {
      const wall = this.walls[i];
      const angle = wall ? wall.sign * Math.min(wall.remaining, rate * LEAD) : this.turn[i] * LEAD;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      aheadX[i] = vx[i] * cos - vy[i] * sin;
      aheadY[i] = vx[i] * sin + vy[i] * cos;
    }
    const wish = this.wishes(count, x, y, aheadX, aheadY, radius, sight);
    const ease = 1 - Math.exp(-dt / EASE);
    for (let i = 0; i < count; i += 1) {
      const speed = Math.hypot(vx[i], vy[i]);
      if (!(speed >= MIN_SPEED)) {
        this.turn[i] = 0;
        this.walls[i] = null;
        this.heading[i] = Number.NaN;
        continue;
      }
      const heading = Math.atan2(vy[i], vx[i]);
      const knocked = Math.abs(headingDelta(this.heading[i], heading)) > KNOCK;
      const wall = nextWallTurn(
        this.walls[i], { x: vx[i], y: vy[i] }, { x: x[i], y: y[i] }, radius[i], width, height, rate * speed, knocked,
      );
      this.walls[i] = wall;
      if (knocked) {
        this.turn[i] = 0;
      }
      // The wall goes first: it does not step aside.
      const goal = wall ? wall.sign * rate : Math.min(Math.max(wish[i] * GAIN, -1), 1) * rate;
      this.turn[i] = wall ? goal : this.turn[i] + (goal - this.turn[i]) * ease;
      let angle = this.turn[i] * dt;
      if (wall) {
        angle = wall.sign * Math.min(rate * dt, wall.remaining);
        wall.remaining -= Math.abs(angle);
      }
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const nextX = vx[i] * cos - vy[i] * sin;
      vy[i] = vx[i] * sin + vy[i] * cos;
      vx[i] = nextX;
      this.heading[i] = heading + angle;
    }
  }

  // Which way and how much each dot wishes to turn, before the limits.
  private wishes(
    count: number, x: Float64Array, y: Float64Array, vx: Float64Array, vy: Float64Array, radius: Float64Array, sight: number,
  ) {
    const wish = new Float64Array(count);
    for (let i = 0; i < count; i += 1) {
      for (let j = i + 1; j < count; j += 1) {
        const dx = x[j] - x[i];
        const dy = y[j] - y[i];
        const wx = vx[j] - vx[i];
        const wy = vy[j] - vy[i];
        const closing = -(dx * wx + dy * wy);
        const ww = wx * wx + wy * wy;
        if (ww < ALIKE || closing <= 0 || closing > sight * ww) {
          continue;
        }
        // Where j is, seen from i, when they are closest.
        const time = closing / ww;
        const passX = dx + wx * time;
        const passY = dy + wy * time;
        const pass = Math.hypot(passX, passY);
        const room = (radius[i] + radius[j]) * (1 + ROOM / 2);
        if (pass >= room) {
          continue;
        }
        const urgency = (1 - time / sight) ** 2 * (1 - (1 - GRAZE) * (pass / room));
        wish[i] += urgency * sideOf(vx[i], vy[i], passX, passY);
        wish[j] += urgency * sideOf(vx[j], vy[j], -passX, -passY);
      }
    }
    return wish;
  }
}

// 1 turns clockwise, -1 the other way, away from the side the other passes
// on. One that comes straight on is passed clockwise by both.
function sideOf(vx: number, vy: number, passX: number, passY: number) {
  return vx * passY - vy * passX > 1e-9 ? -1 : 1;
}
