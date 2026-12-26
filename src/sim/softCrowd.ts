// Soft creatures that crawl over each other: overlap is allowed and only
// resisted (`Resistance`), each body crawls at its own speed (`Crawl`), and
// one common order says which lies on top. Pure code, no Rapier or DOM.
// Spec: `Proposed: soft creatures that crawl over each other`; `Sway` and the
// pulsed crawl: `Proposed: Sway and a pulsed crawl for the soft creatures`;
// the swing grown along the body: `Step 1c, a swing that grows along the body`.

import { vectorLength } from './vectorLength';

// The most bodies the crowd rules act for, every build alike. 500: spec
// `Proposed: 500 crawlers` (300 until 2026-12-27). `Thread` had a lower
// cap (100, then 200) until the user's decision of 2026-12-27: any length
// may have 500 and run slowly; a slow scene is understood, and presets are
// set with care. Worst case measured (PC, Node): 500 `Thread` at `Size`
// 100, all bodies piled up, about 210 ms a step (the phone about 3 times
// that, near 1 to 2 fps).
export const SOFT_MAX_COUNT = 500;
// Seconds in which a pushed body gets back to its own motion: only the
// difference from the own motion fades, so a swinging heading or a pulsing
// speed shows in full and on time.
export const CRAWL_EASE = 0.5;
// The heading wanders: a turn rate (rad/s) that drifts at random, about this
// large, and lasts about `WANDER_TIME` seconds. Without it bodies crawl in
// straight lines, which looks mechanical; much more and a slow body coils up
// (its turning circle shorter than its body).
export const WANDER_TURN = 0.25;
export const WANDER_TIME = 1.5;
// Row `ゆらぎ` `少なく`: the wander at this share, for a regular S.
export const WANDER_CALM = 0.2;
// The body behind the head: a chain of joints that follows the head like a
// rope (radii apart). The head is joint 0, at the physics centre.
export const JOINT_SPACING = 0.4;
export const JOINTS = 9;
// The sharpest bend at one joint (rad). Bent tighter than the body is wide,
// a drawn body folds over itself; 0.35 keeps the bend's radius above 1.1
// radii, and the whole body can still curl through 160 degrees.
export const MAX_BEND = 0.35;
// Discs along the body (joint, radius in radii) for touching and for
// resistance along the whole body. The first is the head.
export const BODY_DISCS: ReadonlyArray<readonly [number, number]> = [[0, 1], [3, 1], [6, 1], [8, 0.7]];

// A body's build: how many joints, how far apart (radii), the sharpest bend
// at one joint (rad), and its discs (joint, radius in radii).
export type SoftBody = {
  joints: number;
  spacing: number;
  maxBend: number;
  discs: ReadonlyArray<readonly [number, number]>;
};
// The first build: about 3 times as long as it is wide.
export const STOUT_BODY: SoftBody = { joints: JOINTS, spacing: JOINT_SPACING, maxBend: MAX_BEND, discs: BODY_DISCS };
// The second build (2026-12-19), from the user's look at videos of
// maggots: about 7 times as long as it is wide (width 1 radius, length
// about 7). Discs of half a radius on every other joint; a joint may bend
// 0.5 rad, so the bend's radius (0.8) stays above the drawn half-width, the
// squirm's swell included.
export const SLENDER_BODY: SoftBody = {
  joints: 17,
  spacing: 0.4,
  maxBend: 0.5,
  discs: [...Array.from({ length: 8 }, (_, k) => [k * 2, 0.5] as const), [16, 0.45] as const],
};
// The third build (2026-12-20), toward snakes and parasites: the slender
// build twice as long, about 13 times as long as it is wide.
export const LONG_BODY: SoftBody = {
  joints: 33,
  spacing: 0.4,
  maxBend: 0.5,
  discs: [...Array.from({ length: 16 }, (_, k) => [k * 2, 0.5] as const), [32, 0.45] as const],
};
// A body that is its head alone: what an app dot of any other shape is to
// the crawl and the resistance (spec `Proposed: the soft creatures in the
// app`).
export const DOT_BODY: SoftBody = { joints: 1, spacing: JOINT_SPACING, maxBend: MAX_BEND, discs: [[0, 1]] };

// The fourth build (2026-12-20), for the smooth parasite and the snake: the
// long build at half the width, about 26 times as long as it is wide (an
// `Anisakis` larva is about 24 to 40). The same joints, spacing and bend
// limit, so it moves exactly as the long build; only the touch discs are
// smaller, a quarter radius on every joint (they overlap, so the side is
// smooth). Spec: `Proposed: step 2, a smooth parasite skin and a snake skin`.
export const THIN_BODY: SoftBody = {
  joints: 33,
  spacing: 0.4,
  maxBend: 0.5,
  discs: Array.from({ length: 33 }, (_, k) => [k, 0.25] as const),
};
// The fifth build (2026-12-25), `Thread`: the thin build twice as long,
// about 52 times as long as it is wide (an earthworm or a long parasite).
// The same spacing, bend limit and discs, so it moves as the thin build
// over twice the length. Spec: `Proposed: one more, longer Build for the
// crawlers`.
export const THREAD_BODY: SoftBody = {
  joints: 65,
  spacing: 0.4,
  maxBend: 0.5,
  discs: Array.from({ length: 65 }, (_, k) => [k, 0.25] as const),
};

// Now and then a body turns hard, its path curling at `TURN_RADIUS`
// (radii) through a random angle from `TURN_LEAST` to `TURN_MOST` (rad),
// so the body behind bends into a tight hook: about every `TURN_EVERY`
// seconds, while it crawls, and never before it has crawled its own length
// since the last, so a hook never closes into a coil. With turns on, a
// body meeting a wall turns away along such a hook instead of flipping.
export const TURN_EVERY = 5;
export const TURN_RADIUS = 1;
export const TURN_LEAST = Math.PI / 2;
export const TURN_MOST = Math.PI * 0.9;

// The squirm, a wave of shortening drawn along the body, runs one wave per
// stride crawled (radii): a faster body makes more waves. At radius 12 and
// `Crawl` 20 px/s one wave takes 1.4 s, the period it was first drawn with.
export const SQUIRM_STRIDE = (20 * 1.4) / 12;

// `Sway`: the heading crawled along swings by `sway sin(phase)`, the phase
// moving one cycle per wavelength crawled. `SWAY_ANGLE` is the snake's swing
// (rad). The wavelength is set per build so that the snake's S, at its
// tightest, bends `SWAY_CURVE` of what the build can bend; a gentler sway
// uses the same wave, so its S is as long and less wide. Sideways on the
// ground the S reaches `sway × wavelength / 2 pi`: at the snake's swing
// about 1.6 radii on the slender build, 2.4 on the stout one. (The first
// values, 0.5 rad and 0.7 body lengths, reached 0.36 radii: not seen.)
export const SWAY_ANGLE = 1.2;
export const SWAY_CURVE = 0.7;
// `蛇行` `深く` (the snake, 2026-12-20): a deeper swing. Above `SWAY_ANGLE`
// the wavelength grows with the swing, so the tightest bend stays the same
// and the S is wider as well as longer (width over length `sway / 2 pi`).
export const SWAY_DEEP = 1.6;

// The sway's wavelength (radii) on build `body` at swing `sway`: the snake's
// wave for any swing up to `SWAY_ANGLE`, longer beyond it.
export function swayWave(body: SoftBody, sway = SWAY_ANGLE) {
  return (2 * Math.PI * Math.max(sway, SWAY_ANGLE) * body.spacing) / (SWAY_CURVE * body.maxBend);
}

// `蛇行` `胴から` (the snake, step 1c): the head crawls a gently curving path
// (no sway on its course), and the body is laid on that path with a wave of
// sideways bending. The wave stands still on the ground (its phase set by
// where on the path a part is), so the body flows through the bends. Its
// reach, in radii, is `BODY_SWING` at most: `BODY_HEAD` of that at the head,
// growing to the full reach at `BODY_FULL` of the length and full to the
// tail; over the last `TAIL_SHARE` the tail lags by up to `TAIL_LAG` rad (the
// whip). The wavelength is the deep sway's. The body keeps its length: each
// joint is laid toward its waved place at the joint spacing, within the bend
// limit, so a bent body covers less of the path.
export const BODY_SWING = 2;
export const BODY_HEAD = 0.15;
export const BODY_FULL = 0.4;
export const TAIL_SHARE = 0.15;
export const TAIL_LAG = 0.6;
// `波の数` (step 2b, 2026-12-20): `waves` whole waves on the body, at a
// reach that keeps the tightest bend no tighter than `bendRadius` (radii).
// A wave uses up body length: a body swung sideways covers less ground
// (one wave of reach A takes at least 4A of body), so the wavelength is
// solved together with the reach, the head's calm front (`BODY_HEAD`,
// `BODY_FULL`) included, until `waves` waves fit on the ground the body
// covers. Curvature of a sine of reach A and wave number k at its peak:
// A k^2. Returns radii. Spec: `Step 2b, two waves along the body`.
export function bodyWaveShape(body: SoftBody, waves: number, bendRadius: number) {
  const length = (body.joints - 1) * body.spacing;
  const SAMPLES = 64;
  let wavelength = length / waves;
  let reach = 0;
  for (let round = 0; round < 60; round += 1) {
    const k = (2 * Math.PI) / wavelength;
    reach = Math.min(BODY_SWING, 1 / (bendRadius * k * k));
    // Ground covered: each piece of body, slanted by the wave, covers its
    // length over the mean stretch of a sine of that slope.
    let covered = 0;
    for (let q = 0; q < SAMPLES; q += 1) {
      const u = (q + 0.5) / SAMPLES;
      const slope = reach * k * (BODY_HEAD + (1 - BODY_HEAD) * smooth(u / BODY_FULL));
      let stretch = 0;
      for (let t = 0; t < 16; t += 1) stretch += Math.sqrt(1 + (slope * Math.cos(((t + 0.5) * Math.PI) / 16)) ** 2) / 16;
      covered += length / SAMPLES / stretch;
    }
    wavelength = (wavelength + covered / waves) / 2;
  }
  return { wavelength, reach };
}
// `2つ`: bends as tight as the rope may bend (`maxBend` per `spacing`, a
// radius of 0.8 on the long and thin builds); `2つ・深く`: tighter, a radius
// of `WAVE_BEND_DEEP`, still twice the thin build's half-width.
export const WAVE_BEND_DEEP = 0.5;
// Where the path bends hard (a hairpin after a wall, a hard turn), the body
// follows the bend and the wave fades: fully there from `FOLD_FROM` of the
// bend limit down, gone from `FOLD_TO` up, judged over two joints each way.
// Without it, in a hairpin the path's direction flips from joint to joint,
// the wave's "sideways" flips with it, and the body shook from side to side.
export const FOLD_FROM = 0.3;
export const FOLD_TO = 0.8;
// The fade changes by at most `FOLD_RAMP` from one joint to the next (the
// wave comes back over about 7 joints), and eases over `FOLD_EASE` seconds.
// A fade that jumped between two joints left a gap in the waved places
// (23 px at the end of a hairpin) and shifted it as the fold moved on.
export const FOLD_RAMP = 0.15;
export const FOLD_EASE = 0.1;

// The pulsed crawl: the own speed is `Crawl (1 + pulse cos(squirm))`, so the
// head reaches forward while the front stretches and nearly stops between.
// The mean over a wave stays `Crawl`. At 1 the head stops once a wave.
export const PULSE_DEPTH = 0.9;

// The body follows the head's step in pieces no longer than this share of
// the joint spacing. Pulled in one long piece, the rope cuts its corners
// more, so a fast body's S came out narrower than a slow one's (at 150 px/s
// a step is 2.5 px against joints 4.8 px apart: the S 15% narrower). At
// `Crawl` 20 a step (0.33 px) is shorter than a piece: one piece, as before.
export const FOLLOW_PIECE = 0.1;

// The most grid cells across or down in the pair search (`nearPairs`).
const GRID_MOST = 256;

const GOLDEN = Math.PI * (3 - Math.sqrt(5));

export type SoftReach = 'off' | 'head' | 'body';

export type SoftParams = {
  // At full overlap, the rate (/s) at which two bodies' relative velocity
  // fades; half overlap gives half. 0: none.
  resistance: number;
  // Where bodies resist: at the head only, along the whole body, or not at all.
  reach: SoftReach;
  // Own speed (px/s) along the own heading; 0: no drive and no wander.
  crawl: number;
  // Whether bodies now and then turn hard (`TURN_EVERY`).
  turns?: boolean;
  // `Sway`: the swing of the heading (rad); 0 or left out: none.
  sway?: number;
  // How deep the crawl pulses with the squirm (0 to 1); 0 or left out: even.
  pulse?: number;
  // The wander's size, as a share of `WANDER_TURN`; left out: 1.
  wander?: number;
  // `胴から`: the largest sideways reach of the body's wave (radii); 0 or
  // left out: none, the body lies on the head's path.
  undulate?: number;
  // The body's wavelength with `undulate` (radii, `bodyWaveShape`); 0 or
  // left out: the deep sway's.
  bodyWave?: number;
  width: number;
  height: number;
};

export class SoftCrowd {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly vx: Float64Array;
  readonly vy: Float64Array;
  // Where the body wants to crawl (rad).
  readonly heading: Float64Array;
  readonly radius: Float64Array;
  // Joint positions, `body.joints` (x, y) pairs a body, head first: where the
  // body is drawn and touches.
  readonly joints: Float64Array;
  // The rope along the head's path, laid out as `joints`; the same as
  // `joints` unless the body's wave (`undulate`) bends the body off it.
  private readonly path: Float64Array;
  private readonly aims: Float64Array;
  private readonly bends: Float64Array;
  private readonly fades: Float64Array;
  // The eased fade per body and path joint (1: the full wave).
  private readonly fold: Float64Array;
  // The common order: a higher rank is drawn later, on top.
  readonly rank: Float64Array;
  // 1 while the body lies on at least one other (a lower rank it touches).
  readonly onTop: Uint8Array;
  // Pairs touching now (`i * count + j`, i < j).
  touching = new Set<number>();
  // The squirm's phase (rad), for the drawing and the pulsed crawl.
  readonly squirm: Float64Array;
  private readonly turn: Float64Array;
  // The sway's phase (rad), moving with the distance crawled.
  private readonly swing: Float64Array;
  // The own velocity of the last step, and whether there is one.
  private readonly ownX: Float64Array;
  private readonly ownY: Float64Array;
  private driven = false;
  private readonly box: Float64Array;
  private readonly found = { depth: 0, headDepth: 0, bestA: 0, bestB: 0 };
  // How `meet` finds the pairs that may touch: a grid of near bodies with
  // the skips along the body in `deepest`, or every pair and every disc
  // (the search before; the same result, kept for the tests and the
  // measures).
  pairSearch: 'grid' | 'all' = 'grid';
  private cellStart = new Int32Array(0);
  private cellFill = new Int32Array(0);
  private cellBodies = new Int32Array(0);
  private pairKeys = new Int32Array(0);
  // The longest joint-to-joint step along each body this frame (px), and
  // the discs as flat lists (joint, size): for `deepest`.
  private readonly segment: Float64Array;
  private readonly discJoint: Int32Array;
  private readonly discScale: Float64Array;
  private readonly discMost: number;
  // Angle still to turn in a hard turn (rad, signed); 0: none.
  private readonly hook: Float64Array;
  // Distance crawled since the last hard turn ended (px).
  private readonly since: Float64Array;
  private readonly reach: number;
  private readonly degree: Int32Array;
  private top: number;
  private bottom = 0;
  private spare = NaN;

  constructor(
    readonly count: number,
    radius: number,
    speed: number,
    width: number,
    height: number,
    private readonly random: () => number = Math.random,
    readonly body: SoftBody = STOUT_BODY,
  ) {
    // How far a body reaches from its head (radii), to skip pairs far apart.
    this.reach = (body.joints - 1) * body.spacing + 1;
    this.x = new Float64Array(count);
    this.y = new Float64Array(count);
    this.vx = new Float64Array(count);
    this.vy = new Float64Array(count);
    this.heading = new Float64Array(count);
    this.radius = new Float64Array(count).fill(radius);
    this.joints = new Float64Array(count * body.joints * 2);
    this.path = new Float64Array(count * body.joints * 2);
    this.aims = new Float64Array(body.joints * 2);
    this.bends = new Float64Array(body.joints);
    this.fades = new Float64Array(body.joints);
    this.fold = new Float64Array(count * body.joints).fill(1);
    this.rank = new Float64Array(count);
    this.onTop = new Uint8Array(count);
    this.turn = new Float64Array(count);
    this.hook = new Float64Array(count);
    this.since = new Float64Array(count).fill(Infinity);
    this.degree = new Int32Array(count);
    this.swing = new Float64Array(count);
    this.box = new Float64Array(count * 4);
    this.segment = new Float64Array(count);
    this.discJoint = Int32Array.from(body.discs, ([joint]) => joint);
    this.discScale = Float64Array.from(body.discs, ([, size]) => size);
    this.discMost = Math.max(...this.discScale);
    this.ownX = new Float64Array(count);
    this.ownY = new Float64Array(count);
    // Spread by the golden angle, so a crowd does not squirm in step; no
    // draw from `random`, so a seed gives the same crowd as before.
    this.squirm = Float64Array.from({ length: count }, (_, i) => (i * GOLDEN) % (Math.PI * 2));
    for (let i = 0; i < count; i += 1) {
      const angle = random() * Math.PI * 2;
      this.place(i, radius + random() * Math.max(width - 2 * radius, 0), radius + random() * Math.max(height - 2 * radius, 0), angle);
      this.vx[i] = Math.cos(angle) * speed;
      this.vy[i] = Math.sin(angle) * speed;
      this.rank[i] = i;
    }
    this.top = count;
  }

  // Puts a body at (x, y), heading `angle`, its body straight behind it.
  place(i: number, x: number, y: number, angle: number) {
    this.x[i] = x;
    this.y[i] = y;
    this.heading[i] = angle;
    const n = this.body.joints;
    const spacing = this.body.spacing * this.radius[i];
    for (let k = 0; k < n; k += 1) {
      this.joints[(i * n + k) * 2] = x - Math.cos(angle) * spacing * k;
      this.joints[(i * n + k) * 2 + 1] = y - Math.sin(angle) * spacing * k;
    }
    this.path.set(this.joints.subarray(i * n * 2, (i + 1) * n * 2), i * n * 2);
  }

  step(dt: number, params: SoftParams) {
    this.crawl(dt, params);
    this.meet(dt, params);
    this.move(dt, params);
  }

  // The same rules for a crowd whose heads another engine moves (the app):
  // `drive` and `meetOthers` (the resistance and the order) change `vx`,
  // `vy` before that engine's step;
  // `trace` lays the bodies after it, once `x`, `y` hold where the heads
  // went; `meetWalls` turns the heading of a head the engine stopped at a
  // wall.
  drive(dt: number, params: SoftParams) {
    this.crawl(dt, params);
  }

  meetOthers(dt: number, params: SoftParams) {
    this.meet(dt, params);
  }

  trace(dt: number, { undulate = 0, bodyWave = 0 }: SoftParams) {
    for (let i = 0; i < this.count; i += 1) {
      const base = i * this.body.joints * 2;
      const fromX = this.path[base];
      const fromY = this.path[base + 1];
      // A head moved further than its body is long in one step (put back
      // inside after a resize, say) starts again straight behind itself.
      if (vectorLength(this.x[i] - fromX, this.y[i] - fromY) > this.reach * this.radius[i]) {
        this.place(i, this.x[i], this.y[i], this.heading[i]);
      } else {
        this.followTo(i, fromX, fromY, this.x[i], this.y[i]);
      }
      this.lay(i, undulate, bodyWave, dt);
    }
  }

  // Moves body `i`'s squirm and body-wave phases on by `distance` (px), as
  // `drive` does for the distance crawled: for a head that something else
  // moves (the Ball under `Crawler`), so it squirms as it goes and its body
  // wave stands on the ground.
  advance(i: number, distance: number, { undulate = 0, bodyWave = 0 }: SoftParams) {
    if (!(distance > 0)) return;
    const r = this.radius[i];
    this.squirm[i] = (this.squirm[i] + (2 * Math.PI * distance) / (SQUIRM_STRIDE * r)) % (Math.PI * 2);
    if (undulate > 0) {
      const wave = bodyWave || swayWave(this.body, SWAY_DEEP);
      this.swing[i] = (this.swing[i] + (2 * Math.PI * distance) / (wave * r)) % (Math.PI * 2);
    }
  }

  // A head within `margin` (px) of a wall with its heading into it turns
  // as it would on the trial page.
  meetWalls(margin: number, { width, height, turns }: SoftParams) {
    for (let i = 0; i < this.count; i += 1) {
      const r = this.radius[i];
      const x = this.x[i];
      const y = this.y[i];
      if (x < r + margin || x > width - r - margin) this.wallTurn(i, x < r + margin, true, turns);
      if (y < r + margin || y > height - r - margin) this.wallTurn(i, y < r + margin, false, turns);
    }
  }

  // Turns body `i`'s heading and its last own motion by `angle` (rad): a
  // turn it chose (the app's `Weave`), which the drive then keeps.
  turnBy(i: number, angle: number) {
    this.heading[i] += angle;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const x = this.ownX[i];
    const y = this.ownY[i];
    this.ownX[i] = x * c - y * s;
    this.ownY[i] = x * s + y * c;
  }

  // At a wall (`low`: the left or top one; `acrossX`: a side wall), a
  // heading into it is mirrored with the last own motion, so the drive does
  // not pull back; with hard turns it starts a hook instead.
  private wallTurn(i: number, low: boolean, acrossX: boolean, turns: boolean | undefined) {
    if (acrossX) {
      if (turns) this.turnFrom(i, low ? 1 : -1, 0);
      else if (low === Math.cos(this.heading[i]) < 0) {
        this.heading[i] = Math.PI - this.heading[i];
        this.ownX[i] = -this.ownX[i];
      }
    } else if (turns) {
      this.turnFrom(i, 0, low ? 1 : -1);
    } else if (low === Math.sin(this.heading[i]) < 0) {
      this.heading[i] = -this.heading[i];
      this.ownY[i] = -this.ownY[i];
    }
  }

  // Indices from the bottom of the heap to the top.
  drawOrder(): Int32Array {
    return Int32Array.from(this.rank.keys()).sort((a, b) => this.rank[a] - this.rank[b]);
  }

  private crawl(dt: number, { crawl, turns, sway = 0, pulse = 0, wander = 1, undulate = 0, bodyWave = 0 }: SoftParams) {
    if (!(crawl > 0)) {
      this.driven = false;
      return;
    }
    const fade = Math.exp(-dt / CRAWL_EASE);
    const keep = Math.exp(-dt / WANDER_TIME);
    const kick = wander * WANDER_TURN * Math.sqrt(1 - keep * keep);
    const { joints, spacing } = this.body;
    const wave = undulate > 0 ? bodyWave || swayWave(this.body, SWAY_DEEP) : swayWave(this.body, sway);
    for (let i = 0; i < this.count; i += 1) {
      const r = this.radius[i];
      this.squirm[i] = (this.squirm[i] + (2 * Math.PI * crawl * dt) / (SQUIRM_STRIDE * r)) % (Math.PI * 2);
      // The own speed of the moment, and the distance it crawls this step.
      const speed = crawl * (1 + pulse * Math.cos(this.squirm[i]));
      const crawled = speed * dt;
      this.turn[i] = this.turn[i] * keep + kick * this.gauss();
      this.heading[i] += this.turn[i] * dt;
      if (turns) {
        this.since[i] += crawled;
        const length = (joints - 1) * spacing * r;
        if (this.hook[i] === 0 && this.since[i] > length && this.random() < dt / TURN_EVERY) {
          const angle = TURN_LEAST + this.random() * (TURN_MOST - TURN_LEAST);
          this.hook[i] = this.random() < 0.5 ? -angle : angle;
        }
        if (this.hook[i] !== 0) {
          // The path's curve, not a rate: as tight at any speed.
          const step = Math.min(crawled / (TURN_RADIUS * r), Math.abs(this.hook[i]));
          const side = Math.sign(this.hook[i]);
          this.heading[i] += side * step;
          this.hook[i] -= side * step;
          if (Math.abs(this.hook[i]) < 1e-9) this.hook[i] = 0;
          this.since[i] = 0;
        }
      }
      let course = this.heading[i];
      if (sway > 0 || undulate > 0) {
        this.swing[i] = (this.swing[i] + (2 * Math.PI * crawled) / (wave * r)) % (Math.PI * 2);
        course += sway * Math.sin(this.swing[i]);
      }
      const ownX = Math.cos(course) * speed;
      const ownY = Math.sin(course) * speed;
      // Own motion plus a difference that fades (on the first driven step
      // the difference is taken from the new own motion, as before).
      const lastX = this.driven ? this.ownX[i] : ownX;
      const lastY = this.driven ? this.ownY[i] : ownY;
      this.vx[i] = ownX + (this.vx[i] - lastX) * fade;
      this.vy[i] = ownY + (this.vy[i] - lastY) * fade;
      this.ownX[i] = ownX;
      this.ownY[i] = ownY;
    }
    this.driven = true;
  }

  // Finds who touches whom, resists, and keeps the order. The pairs are
  // taken in the order of `i * count + j` whichever search finds them, as
  // `resist` and `firstTouch` depend on it: the grid gives the same motion
  // as every pair.
  private meet(dt: number, params: SoftParams) {
    const n = this.count;
    const now = new Set<number>();
    this.fillBoxes();
    const pairs = this.pairSearch === 'all' ? this.everyPair() : this.nearPairs();
    for (let p = 0; p < pairs.length; p += 1) {
      const key = pairs[p];
      this.meetPair(Math.floor(key / n), key % n, now, dt, params);
    }
    for (const key of this.touching) {
      if (!now.has(key)) {
        this.degree[Math.floor(key / n)] -= 1;
        this.degree[key % n] -= 1;
      }
    }
    this.touching = now;
    this.onTop.fill(0);
    for (const key of now) {
      const i = Math.floor(key / n);
      const j = key % n;
      this.onTop[this.rank[i] > this.rank[j] ? i : j] = 1;
    }
  }

  // Bodies i < j whose boxes meet: the touch, the resistance and the order.
  private meetPair(i: number, j: number, now: Set<number>, dt: number, { resistance, reach }: SoftParams) {
    const far = this.reach * (this.radius[i] + this.radius[j]);
    const hx = this.x[j] - this.x[i];
    const hy = this.y[j] - this.y[i];
    if (hx * hx + hy * hy > far * far) {
      return;
    }
    this.deepest(i, j);
    const { depth, headDepth, bestA, bestB } = this.found;
    if (depth <= 0) {
      return;
    }
    const key = i * this.count + j;
    now.add(key);
    if (!this.touching.has(key)) {
      this.firstTouch(i, j, bestA, bestB);
    }
    const resisted = reach === 'body' ? depth : reach === 'head' ? headDepth : 0;
    if (resistance > 0 && resisted > 0) {
      this.resist(i, j, resistance * resisted, dt);
    }
  }

  // The pairs whose boxes meet, as keys `i * count + j` (i < j) in rising
  // order: the same pairs and order as every pair with `boxesMeet`. Each
  // body is listed in the grid cells its box covers, the cells as large as
  // the largest box, so a box covers at most 2 x 2 cells. A pair is taken
  // only in the cell holding the low corner of where its boxes overlap
  // (a point inside both), so it is found once. The cost grows with the
  // count and the crowding, not with the count squared.
  private nearPairs(): Int32Array {
    const n = this.count;
    const box = this.box;
    let left = Infinity;
    let topEdge = Infinity;
    let right = -Infinity;
    let bottomEdge = -Infinity;
    let size = 0;
    for (let i = 0; i < n; i += 1) {
      left = Math.min(left, box[i * 4]);
      topEdge = Math.min(topEdge, box[i * 4 + 1]);
      right = Math.max(right, box[i * 4 + 2]);
      bottomEdge = Math.max(bottomEdge, box[i * 4 + 3]);
      size = Math.max(size, box[i * 4 + 2] - box[i * 4], box[i * 4 + 3] - box[i * 4 + 1]);
    }
    if (!(n > 1) || !Number.isFinite(left + topEdge + right + bottomEdge) || !(size > 0)) {
      return this.everyPair();
    }
    // A body thrown far off (before the app puts it back) must not make a
    // huge grid: the cells grow instead.
    size = Math.max(size, (right - left) / GRID_MOST, (bottomEdge - topEdge) / GRID_MOST);
    const columns = Math.floor((right - left) / size) + 1;
    const rows = Math.floor((bottomEdge - topEdge) / size) + 1;
    const cells = columns * rows;
    if (this.cellStart.length < cells + 1) {
      this.cellStart = new Int32Array(cells + 1);
      this.cellFill = new Int32Array(cells);
    }
    const start = this.cellStart;
    const fill = this.cellFill;
    start.fill(0, 0, cells + 1);
    const cellOf = (v: number, low: number) => Math.floor((v - low) / size);
    // One flat list of bodies by cell, cell `k` at `start[k]` to
    // `start[k + 1]`: counted, then placed (no arrays made per frame).
    for (let pass = 0; pass < 2; pass += 1) {
      if (pass === 1) {
        for (let k = 0; k < cells; k += 1) {
          start[k + 1] += start[k];
          fill[k] = start[k];
        }
        if (this.cellBodies.length < start[cells]) this.cellBodies = new Int32Array(start[cells] * 2);
      }
      for (let i = 0; i < n; i += 1) {
        const c0 = cellOf(box[i * 4], left);
        const c1 = Math.min(cellOf(box[i * 4 + 2], left), columns - 1);
        const r0 = cellOf(box[i * 4 + 1], topEdge);
        const r1 = Math.min(cellOf(box[i * 4 + 3], topEdge), rows - 1);
        for (let r = r0; r <= r1; r += 1) {
          for (let c = c0; c <= c1; c += 1) {
            const cell = r * columns + c;
            if (pass === 0) start[cell + 1] += 1;
            else this.cellBodies[fill[cell]++] = i;
          }
        }
      }
    }
    let found = 0;
    const bodies = this.cellBodies;
    for (let cell = 0; cell < cells; cell += 1) {
      const from = start[cell];
      const end = start[cell + 1];
      const c = cell % columns;
      const r = (cell - c) / columns;
      for (let p = from; p < end; p += 1) {
        const i = bodies[p];
        for (let q = p + 1; q < end; q += 1) {
          const j = bodies[q];
          if (!this.boxesMeet(i, j)) continue;
          if (cellOf(Math.max(box[i * 4], box[j * 4]), left) !== c) continue;
          if (cellOf(Math.max(box[i * 4 + 1], box[j * 4 + 1]), topEdge) !== r) continue;
          this.keepPair(found, i * n + j);
          found += 1;
        }
      }
    }
    return this.pairKeys.subarray(0, found).sort();
  }

  // Every pair whose boxes meet, in rising order: the search before the
  // grid, kept to check that the grid finds the same.
  private everyPair(): Int32Array {
    const n = this.count;
    let found = 0;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        if (!this.boxesMeet(i, j)) continue;
        this.keepPair(found, i * n + j);
        found += 1;
      }
    }
    return this.pairKeys.subarray(0, found);
  }

  private keepPair(at: number, key: number) {
    if (at === this.pairKeys.length) {
      const grown = new Int32Array(Math.max(at * 2, 64));
      grown.set(this.pairKeys);
      this.pairKeys = grown;
    }
    this.pairKeys[at] = key;
  }

  // Each body's box around its discs (min x, min y, max x, max y), to skip
  // pairs and discs that cannot touch. Only a saving: what touches is the
  // same with or without it.
  private fillBoxes() {
    const { discs, joints: m } = this.body;
    const joints = this.joints;
    const box = this.box;
    for (let i = 0; i < this.count; i += 1) {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const [a, sa] of discs) {
        const x = joints[(i * m + a) * 2];
        const y = joints[(i * m + a) * 2 + 1];
        const r = sa * this.radius[i];
        x0 = Math.min(x0, x - r);
        y0 = Math.min(y0, y - r);
        x1 = Math.max(x1, x + r);
        y1 = Math.max(y1, y + r);
      }
      box[i * 4] = x0;
      box[i * 4 + 1] = y0;
      box[i * 4 + 2] = x1;
      box[i * 4 + 3] = y1;
      let longest = 0;
      for (let k = 1; k < m; k += 1) {
        const dx = joints[(i * m + k) * 2] - joints[(i * m + k - 1) * 2];
        const dy = joints[(i * m + k) * 2 + 1] - joints[(i * m + k - 1) * 2 + 1];
        longest = Math.max(longest, dx * dx + dy * dy);
      }
      this.segment[i] = Math.sqrt(longest);
    }
  }

  private boxesMeet(i: number, j: number) {
    const box = this.box;
    return box[i * 4] < box[j * 4 + 2] && box[j * 4] < box[i * 4 + 2] && box[i * 4 + 1] < box[j * 4 + 3] && box[j * 4 + 1] < box[i * 4 + 3];
  }

  // The deepest overlap of any two discs of bodies i and j (as a share of
  // their radii), the discs that give it, and the heads' overlap alone,
  // into `found`. A disc of i outside j's box touches none of j's. Along
  // j, a disc of j far from disc a of i rules out its neighbours too: no
  // joint of j is further than `segment[j]` from the next, so a disc k
  // joints on is at least `k segment[j]` closer. Those are skipped, as they
  // could not be deeper (only a saving: the result is the same).
  private deepest(i: number, j: number) {
    const m = this.body.joints;
    const joints = this.joints;
    const box = this.box;
    const discJoint = this.discJoint;
    const discScale = this.discScale;
    const discs = discJoint.length;
    const ri = this.radius[i];
    const rj = this.radius[j];
    // A hair longer, so rounding never skips a disc that counts.
    const step = this.segment[j] * (1 + 1e-9) + 1e-12;
    const skips = this.pairSearch === 'grid';
    const found = this.found;
    found.depth = 0;
    found.headDepth = 0;
    found.bestA = 0;
    found.bestB = 0;
    for (let p = 0; p < discs; p += 1) {
      const a = discJoint[p];
      const ax = joints[(i * m + a) * 2];
      const ay = joints[(i * m + a) * 2 + 1];
      const ra = discScale[p] * ri;
      if (ax + ra < box[j * 4] || ax - ra > box[j * 4 + 2] || ay + ra < box[j * 4 + 1] || ay - ra > box[j * 4 + 3]) {
        continue;
      }
      for (let q = 0; q < discs; q += 1) {
        const b = discJoint[q];
        const dx = joints[(j * m + b) * 2] - ax;
        const dy = joints[(j * m + b) * 2 + 1] - ay;
        const reach = ra + discScale[q] * rj;
        if (a === 0 && b === 0) {
          found.headDepth = Math.max(1 - vectorLength(dx, dy) / reach, 0);
        }
        // Only a pair closer than the deepest so far can be deeper.
        const limit = (1 - found.depth) * reach;
        if (dx > limit || dx < -limit || dy > limit || dy < -limit || dx * dx + dy * dy >= limit * limit) {
          // How far this disc lies beyond the reach of any disc of j: the
          // joints within that distance along j are skipped.
          const slack = skips ? vectorLength(dx, dy) - (1 - found.depth) * (ra + this.discMost * rj) : 0;
          if (skips && slack > 0) {
            const span = slack / step;
            while (q + 1 < discs && discJoint[q + 1] - b < span) q += 1;
          }
          continue;
        }
        const d = 1 - vectorLength(dx, dy) / reach;
        if (d > found.depth) {
          found.depth = d;
          found.bestA = a;
          found.bestB = b;
        }
      }
    }
  }

  // The one climbing (its head pointing more at the other) goes on top of
  // all, if it touched nobody; else the other goes below all, if it touched
  // nobody; else nobody moves. So no ring can form, and nobody changes place
  // while touching.
  private firstTouch(i: number, j: number, discI: number, discJ: number) {
    const climbI = this.aim(i, j, discJ);
    const climbJ = this.aim(j, i, discI);
    const up = climbI >= climbJ ? i : j;
    const down = up === i ? j : i;
    if (this.degree[up] === 0) {
      this.top += 1;
      this.rank[up] = this.top;
    } else if (this.degree[down] === 0) {
      this.bottom -= 1;
      this.rank[down] = this.bottom;
    }
    this.degree[i] += 1;
    this.degree[j] += 1;
  }

  // How much body `i`'s heading points at disc `disc` of body `j`.
  private aim(i: number, j: number, disc: number) {
    const m = this.body.joints;
    const dx = this.joints[(j * m + disc) * 2] - this.x[i];
    const dy = this.joints[(j * m + disc) * 2 + 1] - this.y[i];
    const length = vectorLength(dx, dy);
    return length > 0 ? (Math.cos(this.heading[i]) * dx + Math.sin(this.heading[i]) * dy) / length : 0;
  }

  // The pair's relative velocity fades at `rate` (/s), solved exactly so no
  // strength overshoots. Equal and opposite, shared by mass (one density, so
  // by area): the pair's momentum stays, and the smaller one gives way more.
  private resist(i: number, j: number, rate: number, dt: number) {
    const fade = 1 - Math.exp(-2 * rate * dt);
    const mi = this.radius[i] * this.radius[i];
    const mj = this.radius[j] * this.radius[j];
    const dvx = (this.vx[j] - this.vx[i]) * fade;
    const dvy = (this.vy[j] - this.vy[i]) * fade;
    const shareI = mj / (mi + mj);
    const shareJ = mi / (mi + mj);
    this.vx[i] += dvx * shareI;
    this.vy[i] += dvy * shareI;
    this.vx[j] -= dvx * shareJ;
    this.vy[j] -= dvy * shareJ;
  }

  private move(dt: number, { width, height, turns, undulate = 0, bodyWave = 0 }: SoftParams) {
    for (let i = 0; i < this.count; i += 1) {
      const r = this.radius[i];
      let x = this.x[i] + this.vx[i] * dt;
      let y = this.y[i] + this.vy[i] * dt;
      // Walls: the speed and the heading are mirrored; a mirrored heading
      // mirrors the last own motion too, so the drive does not pull back.
      if (x < r || x > width - r) {
        const low = x < r;
        x = low ? r : width - r;
        if (low === this.vx[i] < 0) this.vx[i] = -this.vx[i];
        this.wallTurn(i, low, true, turns);
      }
      if (y < r || y > height - r) {
        const low = y < r;
        y = low ? r : height - r;
        if (low === this.vy[i] < 0) this.vy[i] = -this.vy[i];
        this.wallTurn(i, low, false, turns);
      }
      this.followTo(i, this.x[i], this.y[i], x, y);
      this.lay(i, undulate, bodyWave, dt);
    }
  }

  // Moves head `i` from (fromX, fromY) to (x, y) in short pieces, the body
  // following each.
  private followTo(i: number, fromX: number, fromY: number, x: number, y: number) {
    const pieces = Math.max(1, Math.ceil(vectorLength(x - fromX, y - fromY) / (FOLLOW_PIECE * this.body.spacing * this.radius[i])));
    for (let piece = 1; piece <= pieces; piece += 1) {
      this.x[i] = fromX + ((x - fromX) * piece) / pieces;
      this.y[i] = fromY + ((y - fromY) * piece) / pieces;
      this.follow(i);
    }
    this.x[i] = x;
    this.y[i] = y;
  }

  // Lays the body (`joints`) on its path: on it, or bent off it by the
  // body's wave (`undulate`, radii).
  private lay(i: number, undulate: number, wave: number, dt: number) {
    const { joints: n, spacing: gap, maxBend } = this.body;
    const base = i * n * 2;
    const p = this.path;
    const j = this.joints;
    if (!(undulate > 0)) {
      j.set(p.subarray(base, base + n * 2), base);
      return;
    }
    const r = this.radius[i];
    const spacing = gap * r;
    const wavelength = (wave || swayWave(this.body, SWAY_DEEP)) * r;
    const aims = this.aims;
    const step = (2 * Math.PI) / wavelength;
    // How hard the path bends at each joint (share of the bend limit), and
    // from that, how much of the wave is left there.
    const bends = this.bends;
    const fades = this.fades;
    bends.fill(0);
    for (let k = 1; k < n - 1; k += 1) {
      const q = base + k * 2;
      const ax = p[q] - p[q - 2];
      const ay = p[q + 1] - p[q - 1];
      const bx = p[q + 2] - p[q];
      const by = p[q + 3] - p[q + 1];
      bends[k] = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) / maxBend;
    }
    for (let k = 0; k < n; k += 1) {
      let hardest = 0;
      for (let m = Math.max(k - 2, 0); m <= Math.min(k + 2, n - 1); m += 1) hardest = Math.max(hardest, bends[m]);
      fades[k] = 1 - smooth((hardest - FOLD_FROM) / (FOLD_TO - FOLD_FROM));
    }
    for (let k = 1; k < n; k += 1) fades[k] = Math.min(fades[k], fades[k - 1] + FOLD_RAMP);
    for (let k = n - 2; k >= 0; k -= 1) fades[k] = Math.min(fades[k], fades[k + 1] + FOLD_RAMP);
    const ease = 1 - Math.exp(-dt / FOLD_EASE);
    for (let k = 0; k < n; k += 1) {
      const f = i * n + k;
      this.fold[f] += (fades[k] - this.fold[f]) * ease;
      fades[k] = this.fold[f];
    }
    let fade = fades[0];
    // `along`: where on the path joint k lies (px from the head). A bent body
    // covers less path: each joint is a spacing on from the last, slanted by
    // the wave's slope there. So the phase stays matched to the ground down to
    // the tail.
    let along = 0;
    for (let k = 0; k < n; k += 1) {
      const u = k / (n - 1);
      const full = undulate * r * (BODY_HEAD + (1 - BODY_HEAD) * smooth(u / BODY_FULL));
      const reach = full * fade;
      const lag = TAIL_LAG * smooth((u - (1 - TAIL_SHARE)) / TAIL_SHARE);
      const phase = this.swing[i] - step * along - lag;
      if (k > 0) {
        along += spacing * Math.cos(Math.atan(reach * step * Math.cos(phase)));
      }
      const wave = this.swing[i] - step * along - lag;
      // The path's point and direction (toward the head) at `along`.
      const at = Math.min(along / spacing, n - 1.000001);
      const a = Math.floor(at);
      const t = at - a;
      fade = fades[a] + (fades[a + 1] - fades[a]) * t;
      const off = full * fade * Math.sin(wave);
      const pa = base + a * 2;
      const px = p[pa] + (p[pa + 2] - p[pa]) * t;
      const py = p[pa + 1] + (p[pa + 3] - p[pa + 1]) * t;
      let tx = p[pa] - p[pa + 2];
      let ty = p[pa + 1] - p[pa + 3];
      const length = vectorLength(tx, ty) || 1;
      tx /= length;
      ty /= length;
      aims[k * 2] = px - ty * off;
      aims[k * 2 + 1] = py + tx * off;
    }
    // Each joint goes to the first point after the joint before, along the
    // curve through the waved places, that lies one spacing from it: the
    // search only moves forward (`piece`, `from`), so where the curve comes
    // back near itself (a coil, a squeeze) no joint jumps back across it.
    // Aimed at its own waved place instead, a joint overshot where the places
    // lie closer than a spacing, and the tail zig-zagged at the bend limit.
    // Past the curve's end, on along its last piece.
    j[base] = aims[0];
    j[base + 1] = aims[1];
    let piece = 0;
    let from = 0;
    for (let k = 1; k < n; k += 1) {
      const q = base + k * 2;
      const ox = j[q - 2];
      const oy = j[q - 1];
      let ux = NaN;
      let uy = NaN;
      for (; piece < n - 1; piece += 1, from = 0) {
        const ax = aims[piece * 2] - ox;
        const ay = aims[piece * 2 + 1] - oy;
        const dx = aims[piece * 2 + 2] - aims[piece * 2];
        const dy = aims[piece * 2 + 3] - aims[piece * 2 + 1];
        const last = piece === n - 2;
        const ex = ax + dx;
        const ey = ay + dy;
        if (!last && ex * ex + ey * ey < spacing * spacing) continue;
        // The far crossing of this piece's line with the circle of one
        // spacing: the first point at that distance after `from`, since the
        // distance only grows past the line's nearest point.
        const aa = dx * dx + dy * dy;
        const bb = ax * dx + ay * dy;
        const cc = ax * ax + ay * ay - spacing * spacing;
        const root = Math.sqrt(Math.max(bb * bb - aa * cc, 0));
        const t = Math.max(aa > 1e-12 ? (-bb + root) / aa : 0, from);
        ux = ax + dx * t;
        uy = ay + dy * t;
        from = t;
        break;
      }
      const length = vectorLength(ux, uy);
      if (length > 1e-9) {
        ux /= length;
        uy /= length;
      } else {
        ux = -Math.cos(this.heading[i]);
        uy = -Math.sin(this.heading[i]);
      }
      // No bend limit here: held at the limit, a joint left the curve, and
      // the joints after it, out of reach of the curve, ran off in a straight
      // line (seen where a head pushed back into its own body). The rope
      // keeps the limit and the wave is smooth, so the curve stays within it
      // nearly everywhere.
      j[q] = j[q - 2] + ux * spacing;
      j[q + 1] = j[q - 1] + uy * spacing;
    }
  }

  // At a wall (inward normal nx, ny), a body heading into it starts a hook
  // toward the inside, as large as the bounce would turn it.
  private turnFrom(i: number, nx: number, ny: number) {
    const hx = Math.cos(this.heading[i]);
    const hy = Math.sin(this.heading[i]);
    if (hx * nx + hy * ny >= 0 || this.hook[i] !== 0) {
      return;
    }
    const toInside = Math.atan2(hx * ny - hy * nx, hx * nx + hy * ny);
    this.hook[i] = Math.sign(toInside) * 2 * (Math.abs(toInside) - Math.PI / 2);
  }

  // Each joint keeps its distance to the one before it, like a rope pulled
  // by the head: the body follows the head's path and is pushed along when
  // the head backs into it. No joint bends more than `body.maxBend`.
  private follow(i: number) {
    const { joints: n, maxBend } = this.body;
    const spacing = this.body.spacing * this.radius[i];
    const base = i * n * 2;
    const j = this.path;
    j[base] = this.x[i];
    j[base + 1] = this.y[i];
    for (let k = 1; k < n; k += 1) {
      const p = base + k * 2;
      const dx = j[p] - j[p - 2];
      const dy = j[p + 1] - j[p - 1];
      const length = vectorLength(dx, dy);
      let ux = length > 1e-9 ? dx / length : -Math.cos(this.heading[i]);
      let uy = length > 1e-9 ? dy / length : -Math.sin(this.heading[i]);
      if (k > 1) {
        // The segment before, as a direction from the head toward the tail.
        const px = (j[p - 2] - j[p - 4]) / spacing;
        const py = (j[p - 1] - j[p - 3]) / spacing;
        const bend = Math.atan2(px * uy - py * ux, px * ux + py * uy);
        if (Math.abs(bend) > maxBend) {
          const turn = Math.sign(bend) * maxBend;
          ux = px * Math.cos(turn) - py * Math.sin(turn);
          uy = px * Math.sin(turn) + py * Math.cos(turn);
        }
      }
      j[p] = j[p - 2] + ux * spacing;
      j[p + 1] = j[p - 1] + uy * spacing;
    }
  }

  private gauss() {
    if (!Number.isNaN(this.spare)) {
      const value = this.spare;
      this.spare = NaN;
      return value;
    }
    const u = Math.max(this.random(), 1e-12);
    const v = this.random();
    const length = Math.sqrt(-2 * Math.log(u));
    this.spare = length * Math.sin(2 * Math.PI * v);
    return length * Math.cos(2 * Math.PI * v);
  }
}

function smooth(t: number) {
  const c = Math.min(Math.max(t, 0), 1);
  return c * c * (3 - 2 * c);
}
