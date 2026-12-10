// The TS engine for `Independent overlap` particles, the default since
// 2026-11-19 (spec `Proposed Physics Load Reduction`, step (b); `?ov=rapier`
// brings back Rapier for comparison). Particles never touch each other, so
// the only contacts are the control Ball and the four walls: the work is one
// Ball times N particles per step, with no broad-phase. Pure code, no Rapier
// or DOM; the Ball itself stays a Rapier body and is passed in per step.

import { BallImpactWalk, type BallEnd } from './ballImpacts';
import { impactPan } from './impactPan';
import { wallFrictionBounce } from './wallFriction';
import {
  DISC_INERTIA,
  OVERLAP_ITERATIONS,
  OVERLAP_PUSH_OUT,
  OVERLAP_RESTING_SPEED,
  TOUCH_DISTANCE,
} from './overlapConstants';

export { OVERLAP_ITERATIONS, OVERLAP_PUSH_OUT, OVERLAP_RESTING_SPEED } from './overlapConstants';

export type OverlapBall = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  friction: number;
  // Spin in rad/s (Rapier's `angvel`). Friction at a contact turns both bodies.
  angvel: number;
  // The pointer holds the Ball (`impact` only, see `ballImpacts.ts`).
  held?: boolean;
};

export type OverlapParams = {
  width: number;
  height: number;
  radius: number;
  mass: number;
  friction: number;
  // `Contact Bounce`, used for Ball-particle contacts.
  restitution: number;
  // `Wall Bounce`.
  wallRestitution: number;
  // `Wall friction` (0 to 1); a wall grips a body by this times the body's
  // own `Friction`. Optional for callers that predate it (0: no grip).
  wallFriction?: number;
  linearDamping: number;
  // `Spin damping` of the particles; optional for callers that predate it.
  angularDamping?: number;
  // `surface`: a Ball that reaches a particle within the step stops at it
  // (when not given; the app's default is `impact`). `impact`: the Ball goes
  // from impact to impact within the step (the app's default, see
  // `ballImpacts.ts`). Optional for callers that predate it. The old
  // `sink` (the Ball moved into a particle and was pushed out over the next
  // steps, `?bc=sink`) was removed on 2026-12-07.
  ballContact?: 'surface' | 'impact';
};

export type OverlapImpact = {
  kind: 'particle-wall' | 'ball-particle' | 'ball-wall';
  energy: number;
  // Where it happened across the table, -1 left wall to 1 right wall
  // (`impactPan`).
  pan: number;
};

const WALL_LEFT = 1;
const WALL_RIGHT = 2;
const WALL_TOP = 4;
const WALL_BOTTOM = 8;

export class OverlapParticles {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly vx: Float64Array;
  readonly vy: Float64Array;
  // Spin (rad/s) and the turned angle (rad), for drawing a pattern later.
  readonly angvel: Float64Array;
  readonly angle: Float64Array;
  // Touch state of the previous step, so a contact sounds only when it starts.
  readonly ballTouch: Uint8Array;
  private readonly wallTouch: Uint8Array;
  // Set when the solver pushed the particle this step: a hit that separates
  // within the step still counts as a contact, as in Rapier's events.
  readonly ballPushed: Uint8Array;
  // Relative speed before that push. Rapier reports a contact the step
  // before it resolves it, so its event energy is the approach speed.
  readonly ballHitEnergy: Float64Array;
  // `Size spread`: each particle's own radius, and `(Size / radius)²`, by
  // which its inverse mass differs from a `Size` dot's (one density). Null
  // while every dot is `Size`: the params' radius and mass then hold.
  radius: Float64Array | null = null;
  invMassScale: Float64Array | null = null;
  private readonly impactWalk: BallImpactWalk;
  // Contact scratch, reused every step.
  private contactIndex = new Int32Array(64);
  private contactNx = new Float64Array(64);
  private contactNy = new Float64Array(64);
  private contactTarget = new Float64Array(64);
  private contactDepth = new Float64Array(64);
  private contactEnergy = new Float64Array(64);
  // Relative velocity before solving, and the time of impact (0..1 of the
  // step) for a bounce that happens part way through the step.
  private contactWx = new Float64Array(64);
  private contactWy = new Float64Array(64);
  private contactToi = new Float64Array(64);
  private contactJn = new Float64Array(64);
  private contactJt = new Float64Array(64);

  constructor(readonly count: number) {
    this.x = new Float64Array(count);
    this.y = new Float64Array(count);
    this.vx = new Float64Array(count);
    this.vy = new Float64Array(count);
    this.angvel = new Float64Array(count);
    this.angle = new Float64Array(count);
    this.ballTouch = new Uint8Array(count);
    this.wallTouch = new Uint8Array(count);
    this.ballPushed = new Uint8Array(count);
    this.ballHitEnergy = new Float64Array(count);
    this.impactWalk = new BallImpactWalk(this);
  }

  set(index: number, x: number, y: number, vx: number, vy: number) {
    this.x[index] = x;
    this.y[index] = y;
    this.vx[index] = vx;
    this.vy[index] = vy;
  }

  // Gives each particle its own radius (see `radius`); `size` is `Size`.
  setSizes(radii: ArrayLike<number> | null, size: number) {
    if (!radii) {
      this.radius = null;
      this.invMassScale = null;
      return;
    }
    this.radius = new Float64Array(this.count);
    this.invMassScale = new Float64Array(this.count);
    for (let index = 0; index < this.count; index += 1) {
      const r = radii[index];
      this.radius[index] = r;
      this.invMassScale[index] = r > 0 ? (size * size) / (r * r) : 1;
    }
  }

  // `impact`, instead of `solveBall`: damping, then the whole step of the Ball,
  // walls included. The caller puts the Ball where this says.
  walkBall(dt: number, ball: OverlapBall | null, params: OverlapParams): BallEnd | null {
    this.damp(dt, params);
    if (!ball) {
      this.impactWalk.leave();
      return null;
    }
    return this.impactWalk.run(dt, ball, params);
  }

  private damp(dt: number, params: OverlapParams) {
    const damping = 1 / (1 + dt * params.linearDamping);
    if (damping !== 1) {
      for (let index = 0; index < this.count; index += 1) {
        this.vx[index] *= damping;
        this.vy[index] *= damping;
      }
    }
    const spinDamping = 1 / (1 + dt * (params.angularDamping ?? 0));
    if (spinDamping !== 1) {
      for (let index = 0; index < this.count; index += 1) {
        this.angvel[index] *= spinDamping;
      }
    }
  }

  // Phase 1, before Rapier steps: damping, then the Ball contacts solved with
  // the Ball's velocity for this step. Returns the Ball's new velocity and
  // spin, which the caller writes back to Rapier. `ball` is null while the
  // Ball is absent.
  solveBall(dt: number, ball: OverlapBall | null, params: OverlapParams) {
    this.damp(dt, params);

    if (!ball) {
      return null;
    }

    const unchanged = { vx: ball.vx, vy: ball.vy, angvel: ball.angvel, dx: 0, dy: 0 };
    const contacts = this.findBallContacts(dt, ball, params);
    if (contacts === 0) {
      return unchanged;
    }

    const invBall = ball.mass > 0 ? 1 / ball.mass : 0;
    const invParticle = params.mass > 0 ? 1 / params.mass : 0;
    const invSum = invBall + invParticle;
    if (invSum <= 0) {
      return unchanged;
    }
    // Rapier's default `Average` combine rule.
    const friction = (ball.friction + params.friction) * 0.5;
    const radii = this.radius;
    const invScales = this.invMassScale;
    let bvx = ball.vx;
    let bvy = ball.vy;
    let bw = ball.angvel;
    // Spin terms. A tangential impulse j at the contact point changes the
    // particle's spin by -r j / I_p and the Ball's by -R j / I_b; the contact
    // point's sliding speed then changes by j x tangentMass^-1.
    const R = ball.radius;
    const invInertiaBall = R > 0 ? invBall / (DISC_INERTIA * R * R) : 0;

    for (let pass = 0; pass < OVERLAP_ITERATIONS; pass += 1) {
      for (let c = 0; c < contacts; c += 1) {
        const index = this.contactIndex[c];
        // The particle's own size and mass (`Size spread`).
        const r = radii ? radii[index] : params.radius;
        const invP = invScales ? invParticle * invScales[index] : invParticle;
        const invPair = invScales ? invBall + invP : invSum;
        const invInertiaParticle = r > 0 ? invP / (DISC_INERTIA * r * r) : 0;
        const invTangent = invPair + r * r * invInertiaParticle + R * R * invInertiaBall;
        const left = r;
        const top = r;
        const right = Math.max(params.width - r, left);
        const bottom = Math.max(params.height - r, top);
        const nx = this.contactNx[c];
        const ny = this.contactNy[c];
        const wx = this.vx[index] - bvx;
        const wy = this.vy[index] - bvy;

        // Normal: the pair may separate freely, but not approach faster than
        // the target allows. Accumulated impulse stays >= 0.
        const vn = wx * nx + wy * ny;
        const previousJn = this.contactJn[c];
        const jn = Math.max(previousJn + (this.contactTarget[c] - vn) / invPair, 0);
        const dn = jn - previousJn;
        this.contactJn[c] = jn;

        // Friction: Coulomb, capped by the normal impulse. It acts on the
        // sliding speed of the contact point, which includes both spins
        // (tangent t = (-ny, nx); the particle's surface there moves at
        // -r w_p along t, the Ball's at +R w_b).
        const vt = -wx * ny + wy * nx - r * this.angvel[index] - R * bw;
        const previousJt = this.contactJt[c];
        const limit = friction * jn;
        const jt = Math.min(Math.max(previousJt - vt / invTangent, -limit), limit);
        const tangentStep = jt - previousJt;
        this.contactJt[c] = jt;

        const ix = nx * dn - ny * tangentStep;
        const iy = ny * dn + nx * tangentStep;
        bvx -= ix * invBall;
        bvy -= iy * invBall;
        this.angvel[index] -= r * tangentStep * invInertiaParticle;
        bw -= R * tangentStep * invInertiaBall;

        // A wall holds the particle: it may close its gap to the wall within
        // this step, and no more. The next pass then pushes back on the Ball,
        // so a particle pinned at a wall stops the Ball, as Rapier solves it.
        const px = this.x[index];
        const py = this.y[index];
        this.vx[index] = clamp(this.vx[index] + ix * invP, (left - px) / dt, (right - px) / dt);
        this.vy[index] = clamp(this.vy[index] + iy * invP, (top - py) / dt, (bottom - py) / dt);
      }
    }

    // Overlap is pushed out by moving positions only, so the correction adds
    // no lasting speed (as Rapier removes its correction velocity after
    // solving). Shared by inverse mass; the Ball's share goes to the caller.
    let bdx = 0;
    let bdy = 0;
    // Earliest part-way impact of the Ball this step (1 when none) and its
    // normal. After that impact the Ball stops moving along the normal for
    // the rest of the step and leaves with its new velocity on the next one,
    // as Rapier's CCD clamps motion; along the surface it keeps moving, so
    // a Ball slid along a row of particles is not held at each one.
    // Otherwise it would rebound from where it started the step, short of
    // the particle: a dragged Ball pressed into a particle then floats away
    // from it (U43 `Spiral metalphone`).
    let ballToi = 1;
    let ballToiNx = 0;
    let ballToiNy = 0;
    for (let c = 0; c < contacts; c += 1) {
      const index = this.contactIndex[c];
      const r = radii ? radii[index] : params.radius;
      const invP = invScales ? invParticle * invScales[index] : invParticle;
      const invPair = invScales ? invBall + invP : invSum;
      const left = r;
      const top = r;
      const right = Math.max(params.width - r, left);
      const bottom = Math.max(params.height - r, top);
      if (this.contactJn[c] > 0) {
        this.ballPushed[index] = 1;
        this.ballHitEnergy[index] = this.contactEnergy[c];
        const toi = this.contactToi[c];
        if (toi > 0) {
          if (toi < ballToi) {
            ballToi = toi;
            ballToiNx = this.contactNx[c];
            ballToiNy = this.contactNy[c];
          }
          // Moving with the old velocity until the impact and with the new
          // one after it, instead of with the new one for the whole step.
          // The particle's own velocity change only: the Ball's change is
          // not the particle's, and with a light Ball it would pull a heavy
          // particle towards the Ball. The old velocity is the relative one
          // before solving plus the Ball's velocity before solving.
          const oldVx = this.contactWx[c] + ball.vx;
          const oldVy = this.contactWy[c] + ball.vy;
          this.x[index] = clamp(this.x[index] + (oldVx - this.vx[index]) * toi * dt, left, right);
          this.y[index] = clamp(this.y[index] + (oldVy - this.vy[index]) * toi * dt, top, bottom);
        }
      }
      const nx = this.contactNx[c];
      const ny = this.contactNy[c];
      // One contact after another (Gauss-Seidel), each seeing how far the
      // Ball has already been pushed: many overlapping particles share one
      // correction instead of each adding a full one.
      const depth = this.contactDepth[c] + bdx * nx + bdy * ny;
      if (this.contactDepth[c] <= 0 || depth <= 0) {
        continue;
      }
      const push = (depth * OVERLAP_PUSH_OUT) / invPair;
      const wantX = this.x[index] + nx * push * invP;
      const wantY = this.y[index] + ny * push * invP;
      const gotX = clamp(wantX, left, right);
      const gotY = clamp(wantY, top, bottom);
      this.x[index] = gotX;
      this.y[index] = gotY;
      // What a wall keeps the particle from taking, the Ball takes.
      bdx -= nx * push * invBall + (wantX - gotX);
      bdy -= ny * push * invBall + (wantY - gotY);
    }

    if (ballToi < 1) {
      // The caller moves the Ball by its new velocity for the whole step;
      // this offset makes the end position the old velocity's up to the
      // impact, then the new velocity's part along the surface.
      const along = bvx * ballToiNx + bvy * ballToiNy;
      const slideX = bvx - ballToiNx * along;
      const slideY = bvy - ballToiNy * along;
      bdx += (ball.vx * ballToi + slideX * (1 - ballToi) - bvx) * dt;
      bdy += (ball.vy * ballToi + slideY * (1 - ballToi) - bvy) * dt;
    }
    return { vx: bvx, vy: bvy, angvel: bw, dx: bdx, dy: bdy };
  }

  // Phase 2, after Rapier has moved the Ball: move the particles, bounce
  // them off the walls, and report contacts that started this step.
  // `ball` holds the Ball's position and velocity after the Rapier step.
  integrate(
    dt: number,
    ball: OverlapBall | null,
    params: OverlapParams,
    impacts: OverlapImpact[],
  ) {
    const radii = this.radius;
    let r = params.radius;
    let left = r;
    let top = r;
    let right = params.width - r;
    let bottom = params.height - r;
    let narrowX = right <= left;
    let narrowY = bottom <= top;
    const bounce = params.wallRestitution;
    const grip = (params.wallFriction ?? 0) * params.friction;
    let touchLimit = ball ? ball.radius + r + TOUCH_DISTANCE : 0;

    for (let index = 0; index < this.count; index += 1) {
      if (radii) {
        // The particle's own size (`Size spread`).
        r = radii[index];
        left = r;
        top = r;
        right = params.width - r;
        bottom = params.height - r;
        narrowX = right <= left;
        narrowY = bottom <= top;
        touchLimit = ball ? ball.radius + r + TOUCH_DISTANCE : 0;
      }
      let x = this.x[index] + this.vx[index] * dt;
      let y = this.y[index] + this.vy[index] * dt;
      let vx = this.vx[index];
      let vy = this.vy[index];
      // Speed before any wall bounce: the event energy Rapier reports.
      const approachSpeed = Math.hypot(vx, vy);
      let walls = 0;

      if (narrowX) {
        x = params.width * 0.5;
      } else if (x <= left + TOUCH_DISTANCE) {
        walls |= WALL_LEFT;
        if (x < left) {
          x = Math.min(left + (left - x) * bounce, right);
          const before = vx;
          vx = bounceSpeed(Math.abs(vx), bounce);
          if (grip > 0) {
            const after = wallFrictionBounce(vx, vy, this.angvel[index], r, 1, 0, Math.abs(vx - before), grip);
            vy = after.vy;
            this.angvel[index] = after.angvel;
          }
        }
      } else if (x >= right - TOUCH_DISTANCE) {
        walls |= WALL_RIGHT;
        if (x > right) {
          x = Math.max(right - (x - right) * bounce, left);
          const before = vx;
          vx = -bounceSpeed(Math.abs(vx), bounce);
          if (grip > 0) {
            const after = wallFrictionBounce(vx, vy, this.angvel[index], r, -1, 0, Math.abs(vx - before), grip);
            vy = after.vy;
            this.angvel[index] = after.angvel;
          }
        }
      }

      if (narrowY) {
        y = params.height * 0.5;
      } else if (y <= top + TOUCH_DISTANCE) {
        walls |= WALL_TOP;
        if (y < top) {
          y = Math.min(top + (top - y) * bounce, bottom);
          const before = vy;
          vy = bounceSpeed(Math.abs(vy), bounce);
          if (grip > 0) {
            const after = wallFrictionBounce(vx, vy, this.angvel[index], r, 0, 1, Math.abs(vy - before), grip);
            vx = after.vx;
            this.angvel[index] = after.angvel;
          }
        }
      } else if (y >= bottom - TOUCH_DISTANCE) {
        walls |= WALL_BOTTOM;
        if (y > bottom) {
          y = Math.max(bottom - (y - bottom) * bounce, top);
          const before = vy;
          vy = -bounceSpeed(Math.abs(vy), bounce);
          if (grip > 0) {
            const after = wallFrictionBounce(vx, vy, this.angvel[index], r, 0, -1, Math.abs(vy - before), grip);
            vx = after.vx;
            this.angvel[index] = after.angvel;
          }
        }
      }

      this.x[index] = x;
      this.y[index] = y;
      this.vx[index] = vx;
      this.vy[index] = vy;
      this.angle[index] += this.angvel[index] * dt;

      const started = walls & ~this.wallTouch[index];
      this.wallTouch[index] = walls;
      if (started) {
        // One event per wall, as Rapier reports one per wall pair.
        for (let bit = started; bit; bit &= bit - 1) {
          impacts.push({
            kind: 'particle-wall',
            energy: approachSpeed,
            pan: impactPan(x, params.width),
          });
        }
      }

      let touching = 0;
      if (ball) {
        const dx = x - ball.x;
        const dy = y - ball.y;
        const pushed = this.ballPushed[index];
        touching = pushed || dx * dx + dy * dy <= touchLimit * touchLimit ? 1 : 0;
        this.ballPushed[index] = 0;
        if (touching && !this.ballTouch[index]) {
          impacts.push({
            kind: 'ball-particle',
            energy: pushed ? this.ballHitEnergy[index] : Math.hypot(vx - ball.vx, vy - ball.vy),
            // Midway between the two centres.
            pan: impactPan((x + ball.x) * 0.5, params.width),
          });
        }
      }
      this.ballTouch[index] = touching;
    }
  }

  // Lists the particles that touch the Ball, or will touch it within this
  // step (a swept test, so a fast Ball cannot skip a particle), with the
  // contact normal and the target normal speed.
  private findBallContacts(dt: number, ball: OverlapBall, params: OverlapParams) {
    const radii = this.radius;
    let sumR = ball.radius + params.radius;
    const e = params.restitution;
    let contacts = 0;

    for (let index = 0; index < this.count; index += 1) {
      if (radii) {
        sumR = ball.radius + radii[index];
      }
      const px = this.x[index] - ball.x;
      const py = this.y[index] - ball.y;
      const mx = (this.vx[index] - ball.vx) * dt;
      const my = (this.vy[index] - ball.vy) * dt;
      const distSq = px * px + py * py;
      const reach = sumR + Math.abs(mx) + Math.abs(my);
      if (distSq > reach * reach) {
        continue;
      }

      let nx: number;
      let ny: number;
      let gap: number;
      const dist = Math.sqrt(distSq);
      if (dist < sumR) {
        // Already overlapping: push apart along the center line.
        if (dist > 1e-6) {
          nx = px / dist;
          ny = py / dist;
        } else {
          nx = 1;
          ny = 0;
        }
        gap = dist - sumR;
      } else {
        // Not touching yet. `surface`: any pair that touches within the
        // step is met at its time of impact, so the Ball stops at the
        // particle's surface. A dragged Ball gets the velocity to reach the
        // pointer in one step; with the pointer past a fixed particle it
        // would otherwise move almost all the way into it and be pushed out
        // over several steps, jumping and floating (U43).
        const a = mx * mx + my * my;
        const b = px * mx + py * my;
        if (a <= 1e-12 || b >= 0) {
          continue;
        }
        const disc = b * b - a * (distSq - sumR * sumR);
        if (disc < 0) {
          continue;
        }
        const t = (-b - Math.sqrt(disc)) / a;
        if (t > 1) {
          continue;
        }
        const cx = px + mx * t;
        const cy = py + my * t;
        const cLen = Math.hypot(cx, cy) || 1;
        nx = cx / cLen;
        ny = cy / cLen;
        gap = Math.max(px * nx + py * ny - sumR, 0);
      }

      const wx = this.vx[index] - ball.vx;
      const wy = this.vy[index] - ball.vy;
      const vn = wx * nx + wy * ny;
      let target: number;
      let toi = 0;
      if (vn < -OVERLAP_RESTING_SPEED) {
        target = -e * vn;
        // A bounce part way through the step: the particle first travels to
        // the contact point (corrected after solving).
        toi = gap > 0 && vn < 0 ? Math.min(gap / (-vn * dt), 1) : 0;
      } else if (gap > 0) {
        // Not bouncing: allow it to close the gap, and no more.
        target = -gap / dt;
      } else {
        target = 0;
      }

      if (contacts === this.contactIndex.length) {
        this.growContacts();
      }
      this.contactIndex[contacts] = index;
      this.contactNx[contacts] = nx;
      this.contactNy[contacts] = ny;
      this.contactTarget[contacts] = target;
      this.contactDepth[contacts] = gap < 0 ? -gap : 0;
      this.contactEnergy[contacts] = Math.hypot(wx, wy);
      this.contactWx[contacts] = wx;
      this.contactWy[contacts] = wy;
      this.contactToi[contacts] = toi;
      this.contactJn[contacts] = 0;
      this.contactJt[contacts] = 0;
      contacts += 1;
    }

    return contacts;
  }

  private growContacts() {
    const size = this.contactIndex.length * 2;
    const grow = <T extends Int32Array | Float64Array>(old: T, next: T) => {
      next.set(old);
      return next;
    };
    this.contactIndex = grow(this.contactIndex, new Int32Array(size));
    this.contactNx = grow(this.contactNx, new Float64Array(size));
    this.contactNy = grow(this.contactNy, new Float64Array(size));
    this.contactTarget = grow(this.contactTarget, new Float64Array(size));
    this.contactDepth = grow(this.contactDepth, new Float64Array(size));
    this.contactEnergy = grow(this.contactEnergy, new Float64Array(size));
    this.contactWx = grow(this.contactWx, new Float64Array(size));
    this.contactWy = grow(this.contactWy, new Float64Array(size));
    this.contactToi = grow(this.contactToi, new Float64Array(size));
    this.contactJn = grow(this.contactJn, new Float64Array(size));
    this.contactJt = grow(this.contactJt, new Float64Array(size));
  }
}

function clamp(value: number, min: number, max: number) {
  return value < min ? min : value > max ? max : value;
}

function bounceSpeed(speed: number, bounce: number) {
  return speed < OVERLAP_RESTING_SPEED ? 0 : speed * bounce;
}
