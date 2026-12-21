// The `Fish` shape: a fish seen from above, and how its body bends.
// Pure geometry, no drawing, so it can be tested and reused by both the
// particle mesh and the ball's vector path.
//
// Units are physics radii, centred on the physics disc, nose toward +x. The
// outline is a spindle: a rounded, slightly pointed nose, widest a little
// behind the disc centre (so it always covers the disc), then a long taper;
// it is about 4 body widths long, with two pectoral fins behind the head and
// a fan-shaped tail fin that is not split (from above, a tail fin shows
// nearly edge-on). The tail length does not depend on speed.
//
// The body bends along a spine measured by arc length behind the disc
// centre. Bending changes the spine's direction, not just its sideways
// offset, so the body keeps its length even in a tight C-shaped turn. The
// part in front of the disc centre stays rigid, so the head stays on the
// physics position.

import { headingDelta } from '../sim/facing';

export type Polygon = Array<[number, number]>;

// phase: tail-beat phase in radians. swing: beat size, 0 (still) to 1.
// curl: turn bend, -1 to 1; positive bends toward +y, the inside of a turn
// whose heading angle is increasing.
export type FishPose = { phase: number; swing: number; curl: number };

export const STRAIGHT_FISH: FishPose = { phase: 0, swing: 0, curl: 0 };

export const FISH_NOSE_RADII = 1.35;
export const FISH_TAIL_RADII = 8;
export const FISH_LENGTH_RADII = FISH_NOSE_RADII + FISH_TAIL_RADII;
// Furthest reach sideways of the straight fish (pectoral fins).
export const FISH_HALF_SPAN_RADII = 2.4;

// Beat: a wave travels from head to tail. The spine's angle swings by up to
// FISH_BEAT_ANGLE at the tail tip, growing as u^1.5 along the body; at swing
// 1 the tail tip moves about +-0.7 radii.
export const FISH_BEAT_ANGLE = 0.4;
const FISH_WAVES_ON_BODY = 0.8;
// Turn: the spine's direction changes by up to FISH_CURL_ANGLE from head
// to tail. The body gets thinner toward the tail, and the tail fin is
// thinnest, so it bends most there: the bend angle grows as
// FISH_CURL_EVEN * u + (1 - FISH_CURL_EVEN) * u^3, which makes the
// curvature about 6.6 times larger at the tail tip than near the head.
// These two numbers are the curl's design knobs: total bend and how much
// of it goes to the tail. The user tried 2.2 rad, then 4.4 rad (the tail
// wrapped too far), and chose the middle (2026-11-03).
export const FISH_CURL_ANGLE = 3.3;
const FISH_CURL_EVEN = 0.35;

// Widest point, and its half-width; a little wider than the disc.
const FISH_WIDEST_X = -1;
const FISH_WIDEST_HALF = 1.15;
const FISH_PEDUNCLE_X = -6.3;
const FISH_PEDUNCLE_HALF = 0.12;
const FISH_TAIL_FIN_HALF = 0.5;
// The last part of the fan rounds off to the tip.
const FISH_TAIL_ROUND = 0.25;
const FISH_FIN_ROOT = 1.6;
const FISH_FIN_LENGTH = 1.4;
const FISH_FIN_HALF = 0.32;
const FISH_FIN_ANGLE = (50 * Math.PI) / 180;
// Pectoral fins scull a little, in opposite directions, with the beat.
const FISH_FIN_SCULL = (8 * Math.PI) / 180;

// Body half-width at x (straight fish).
export function fishHalfWidth(x: number) {
  if (x >= FISH_NOSE_RADII || x <= -FISH_TAIL_RADII) {
    return 0;
  }
  if (x >= FISH_WIDEST_X) {
    // Head: a quarter ellipse from the nose to the widest point.
    const t = (x - FISH_WIDEST_X) / (FISH_NOSE_RADII - FISH_WIDEST_X);
    return FISH_WIDEST_HALF * Math.sqrt(1 - t * t);
  }
  if (x >= FISH_PEDUNCLE_X) {
    const t = (x - FISH_WIDEST_X) / (FISH_PEDUNCLE_X - FISH_WIDEST_X);
    return FISH_PEDUNCLE_HALF
      + (FISH_WIDEST_HALF - FISH_PEDUNCLE_HALF) * Math.cos((t * Math.PI) / 2) ** 1.4;
  }
  // Tail fin: a fan that flares out of the narrow peduncle, then rounds off.
  const t = (x - FISH_PEDUNCLE_X) / (-FISH_TAIL_RADII - FISH_PEDUNCLE_X);
  const open = 1 - FISH_TAIL_ROUND;
  if (t <= open) {
    return FISH_PEDUNCLE_HALF
      + (FISH_TAIL_FIN_HALF - FISH_PEDUNCLE_HALF) * Math.sin(((t / open) * Math.PI) / 2) ** 1.2;
  }
  const end = (t - open) / FISH_TAIL_ROUND;
  return FISH_TAIL_FIN_HALF * Math.sqrt(1 - end * end);
}

// What differs between fish forms: lengths in radii from the disc centre, the
// body's outline, and the pectoral fins.
export interface FishForm {
  nose: number;
  tail: number;
  // Furthest reach sideways of the straight fish, with a little room.
  halfSpan: number;
  halfWidth: (x: number) => number;
  fin: {
    // Distance of the root's middle behind the disc centre.
    root: number;
    length: number;
    // From straight back (0) to straight out (90 degrees).
    angle: number;
    // Half-width of the fin at a share of its length.
    half: (along: number) => number;
  };
}

// The app's fish.
export const CLASSIC_FISH: FishForm = {
  nose: FISH_NOSE_RADII,
  tail: FISH_TAIL_RADII,
  halfSpan: FISH_HALF_SPAN_RADII,
  halfWidth: fishHalfWidth,
  fin: {
    root: FISH_FIN_ROOT,
    length: FISH_FIN_LENGTH,
    angle: FISH_FIN_ANGLE,
    // A paddle: widest a little past the middle, rounded at the tip.
    half: (along) => FISH_FIN_HALF * Math.sin(Math.PI * along) ** 0.6 * (0.7 + 0.3 * along),
  },
};

// A koi from above, on trial (`/koi-samples.html`). Measured on three photos
// (platinum, yamabuki and orange ogon): slimmer than the app's fish, widest a
// third of the way back and full for long after it, the pectoral fins right
// behind the head and standing out.
const KOI_LENGTH = 10;
const KOI_NOSE = 1.7;
// The knob for slim or stout: the widest part as a share of the length
// (the photos: 0.19, 0.23, 0.25).
const KOI_WIDTH = 0.212;
// Share of the length from the nose, and the width there as a share of the
// widest (the middle one of the three fish).
const KOI_OUTLINE: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [0.015, 0.33], [0.04, 0.52], [0.08, 0.66], [0.12, 0.765], [0.16, 0.845], [0.2, 0.9], [0.26, 0.965], [0.34, 1],
  [0.42, 0.975], [0.5, 0.905], [0.58, 0.79], [0.66, 0.62], [0.74, 0.42], [0.8, 0.265], [0.85, 0.155],
  // The tail fin, seen nearly edge-on: a narrow blade.
  [0.88, 0.14], [0.93, 0.19], [0.97, 0.17], [0.99, 0.1], [1, 0],
];
// Over the square root of the length, so the nose comes out round.
const koiWidth = smoothCurve(KOI_OUTLINE.map(([along, width]) => [Math.sqrt(along), width]));

export const KOI_FISH: FishForm = {
  nose: KOI_NOSE,
  tail: KOI_LENGTH - KOI_NOSE,
  halfSpan: 2.4,
  halfWidth: (x) => {
    const along = (KOI_NOSE - x) / KOI_LENGTH;
    return along <= 0 || along >= 1 ? 0 : (koiWidth(Math.sqrt(along)) * KOI_WIDTH * KOI_LENGTH) / 2;
  },
  fin: {
    root: 0.25 * KOI_LENGTH - KOI_NOSE,
    length: 1.4,
    angle: (72 * Math.PI) / 180,
    // Broad from the root, rounded at the tip.
    half: (along) => 0.4 * (0.5 + 0.5 * Math.sin((Math.PI / 2) * Math.min(along / 0.7, 1))) * Math.sqrt(1 - along ** 3.5),
  },
};

// A smooth curve through the points that never overshoots them (monotone
// cubic, Fritsch and Carlson).
function smoothCurve(points: Array<[number, number]>) {
  const slopes = points.slice(1).map(([x, y], index) => (y - points[index][1]) / (x - points[index][0]));
  const tangents = points.map((_, index) => {
    const before = slopes[index - 1] ?? slopes[0];
    const after = slopes[index] ?? slopes[slopes.length - 1];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return (x: number) => {
    let index = 0;
    while (index < points.length - 2 && x > points[index + 1][0]) {
      index += 1;
    }
    const [x0, y0] = points[index];
    const [x1, y1] = points[index + 1];
    const h = x1 - x0;
    const t = (x - x0) / h;
    const u = 1 - t;
    return (1 + 2 * t) * u * u * y0 + t * u * u * h * tangents[index]
      + t * t * (3 - 2 * t) * y1 - t * t * u * h * tangents[index + 1];
  };
}

// The spine behind the disc centre. Point j sits at arc length `s[j]`; its
// straight-fish x is -s[j]. With `tailDensity` 0 the points are evenly
// spaced; above 0 (up to 1) the segments shorten toward the tail, where the
// bend is strongest (0.5 makes the last segment a third of the first).
// `angle[j]` is the body direction there (toward the nose), so the normal
// toward +y is (-sin, cos). Tables are precomputed, so one pose costs two
// trig calls per segment plus two per fish.
export class FishSpine {
  readonly s: Float64Array;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly angle: Float64Array;
  private readonly segmentLength: Float64Array;
  private readonly beatSize: Float64Array;
  private readonly waveCos: Float64Array;
  private readonly waveSin: Float64Array;
  private readonly curlSize: Float64Array;

  constructor(readonly length: number, readonly segments: number, tailDensity = 0, tail = FISH_TAIL_RADII) {
    this.s = new Float64Array(segments + 1);
    for (let index = 0; index <= segments; index += 1) {
      const t = index / segments;
      this.s[index] = length * (t + tailDensity * (t - t * t));
    }
    this.segmentLength = new Float64Array(segments);
    this.x = new Float64Array(segments + 1);
    this.y = new Float64Array(segments + 1);
    this.angle = new Float64Array(segments + 1);
    this.beatSize = new Float64Array(segments);
    this.waveCos = new Float64Array(segments);
    this.waveSin = new Float64Array(segments);
    this.curlSize = new Float64Array(segments);
    for (let index = 0; index < segments; index += 1) {
      this.segmentLength[index] = this.s[index + 1] - this.s[index];
      // Midpoint of the segment, as a share of the tail length.
      const u = (this.s[index] + this.s[index + 1]) / 2 / tail;
      this.beatSize[index] = FISH_BEAT_ANGLE * u ** 1.5;
      this.waveCos[index] = Math.cos(2 * Math.PI * FISH_WAVES_ON_BODY * u);
      this.waveSin[index] = Math.sin(2 * Math.PI * FISH_WAVES_ON_BODY * u);
      this.curlSize[index] = -FISH_CURL_ANGLE * (FISH_CURL_EVEN * u + (1 - FISH_CURL_EVEN) * u ** 3);
    }
  }

  compute(pose: FishPose) {
    const { x, y, angle } = this;
    const sinPhase = Math.sin(pose.phase) * pose.swing;
    const cosPhase = Math.cos(pose.phase) * pose.swing;
    let previous = 0;
    for (let index = 0; index < this.segments; index += 1) {
      // sin(phase - wave) = sin(phase)cos(wave) - cos(phase)sin(wave)
      const theta = this.beatSize[index] * (sinPhase * this.waveCos[index] - cosPhase * this.waveSin[index])
        + this.curlSize[index] * pose.curl;
      const step = this.segmentLength[index];
      x[index + 1] = x[index] - step * Math.cos(theta);
      y[index + 1] = y[index] - step * Math.sin(theta);
      angle[index] = index === 0 ? 0 : (previous + theta) / 2;
      previous = theta;
    }
    angle[this.segments] = previous;
    return this;
  }
}

// Fine spine for outlines (the ball, and the texture the mesh bends).
const outlineSpine = ({ tail }: FishForm) => new FishSpine(tail, 160, 0, tail);
const OUTLINE_SPINE = outlineSpine(CLASSIC_FISH);

// Body, then the two pectoral fins, for one pose. Fins are separate polygons
// drawn over the body.
export function fishParts(pose: FishPose = STRAIGHT_FISH, form: FishForm = CLASSIC_FISH): Polygon[] {
  const spine = (form === CLASSIC_FISH ? OUTLINE_SPINE : outlineSpine(form)).compute(pose);
  const finRootIndex = Math.round((form.fin.root / form.tail) * spine.segments);
  const upper: Polygon = [];
  const lower: Polygon = [];
  // Rigid head front, denser near the nose where the outline curves fast.
  const headSteps = 16;
  for (let index = 0; index < headSteps; index += 1) {
    const x = form.nose * Math.cos(((index / headSteps) * Math.PI) / 2);
    const w = form.halfWidth(x);
    upper.push([x, w]);
    lower.push([x, -w]);
  }
  for (let index = 0; index <= spine.segments; index += 1) {
    const w = form.halfWidth(-spine.s[index]);
    const nx = -Math.sin(spine.angle[index]);
    const ny = Math.cos(spine.angle[index]);
    upper.push([spine.x[index] + nx * w, spine.y[index] + ny * w]);
    lower.push([spine.x[index] - nx * w, spine.y[index] - ny * w]);
  }
  // Nose and tail tip are shared by both sides.
  const body: Polygon = [...upper, ...lower.slice(1, -1).reverse()];

  const rootX = spine.x[finRootIndex];
  const rootY = spine.y[finRootIndex];
  const rootAngle = spine.angle[finRootIndex];
  const tx = Math.cos(rootAngle);
  const ty = Math.sin(rootAngle);
  const rootHalf = form.halfWidth(-form.fin.root);
  const fin = (side: 1 | -1) => {
    const angle = form.fin.angle + side * FISH_FIN_SCULL * pose.swing * Math.sin(pose.phase);
    // Backward along the body, turned outward to this side.
    const dx = -tx * Math.cos(angle) - side * ty * Math.sin(angle);
    const dy = -ty * Math.cos(angle) + side * tx * Math.sin(angle);
    const px = -dy;
    const py = dx;
    const bx = rootX - side * ty * (rootHalf - 0.2);
    const by = rootY + side * tx * (rootHalf - 0.2);
    const steps = 16;
    const edge: Polygon = [];
    const other: Polygon = [];
    for (let index = 0; index <= steps; index += 1) {
      const a = index / steps;
      const h = form.fin.half(a);
      const cx = bx + dx * form.fin.length * a;
      const cy = by + dy * form.fin.length * a;
      edge.push([cx + px * h, cy + py * h]);
      other.push([cx - px * h, cy - py * h]);
    }
    return [...edge, ...other.slice(1, -1).reverse()] as Polygon;
  };

  return [body, fin(1), fin(-1)];
}

// Motion. A fish at rest barely moves: a very slow, small beat (one beat in
// 10 s) keeps it alive without looking busy. Faster fish beat faster and
// wider, on the effects' logarithmic speed factor (0 at rest, 1 fast).
const FISH_REST_BEAT_HZ = 0.1;
const FISH_FAST_BEAT_HZ = 3.5;
const FISH_REST_SWING = 0.1;
// Turning: full curl at this heading turn rate (rad/s), reached and
// released over about FISH_CURL_SECONDS.
export const FISH_CURL_FULL_TURN = 4;
const FISH_CURL_SECONDS = 0.12;

function clamp01(value: number) {
  return Math.max(0, Math.min(value, 1));
}

export function fishBeatHz(factor: number) {
  return FISH_REST_BEAT_HZ + (FISH_FAST_BEAT_HZ - FISH_REST_BEAT_HZ) * clamp01(factor);
}

export function fishSwing(factor: number) {
  return FISH_REST_SWING + (1 - FISH_REST_SWING) * clamp01(factor);
}

export { headingDelta };

// The turn rate eases toward the measured one. It is smoothed before it is
// limited: a heading that only changes on some frames (the pointer-driven
// ball) gives rates that alternate between 0 and double, and limiting each
// one first would halve the curl.
export function followTurnRate(rate: number, measured: number, seconds: number) {
  if (!(seconds > 0)) {
    return rate;
  }
  return rate + (measured - rate) * (1 - Math.exp(-seconds / FISH_CURL_SECONDS));
}

// Share of full curl for a smoothed turn rate.
export function curlForTurnRate(rate: number) {
  return Math.max(-1, Math.min(rate / FISH_CURL_FULL_TURN, 1));
}

// Per-fish beat and curl state. One per particle (or the ball).
export class FishMotion {
  phase: number;
  private turnRate = 0;
  private heading: number | null = null;

  constructor(phase = 0) {
    this.phase = phase;
  }

  // `heading` is the body's facing (null while the shape does not turn,
  // which also releases the curl).
  update(factor: number, heading: number | null, seconds: number): FishPose {
    this.phase = (this.phase + Math.PI * 2 * fishBeatHz(factor) * seconds) % (Math.PI * 2);
    let measured = 0;
    if (heading !== null && this.heading !== null && seconds > 0) {
      measured = headingDelta(this.heading, heading) / seconds;
    }
    this.heading = heading;
    this.turnRate = followTurnRate(this.turnRate, measured, seconds);
    return { phase: this.phase, swing: fishSwing(factor), curl: curlForTurnRate(this.turnRate) };
  }
}
