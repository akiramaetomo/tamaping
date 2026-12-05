// The strobe disc: a black record with rings of white marks, like the strobe
// rings on a turntable's platter. Each ring stands still to the eye at its
// own spin. Pure pixels, no DOM (spec `Proposed: the look of the Ball and
// dots`, second prototype).
//
// Why a ring stands still: the physics moves the Ball in fixed steps
// (`FIXED_STEP_SECONDS`, 1/60 s) and every picture shows the angle after a
// whole number of steps. A ring of `marks` evenly spaced marks looks the same
// after a turn of 2 pi / marks; so when one step turns the Ball by exactly
// that (or a whole multiple), each picture shows the marks where they were.
// The screen's refresh rate does not matter: a 120 Hz screen shows each step
// twice, and a frame that runs two steps still lands on a mark. Spinning a
// little faster or slower, the ring creeps slowly forward or back.
// Technique: docs/tech/marble-textures.md, `The Strobe Disc`.

import { type Px, type Rgb, type SkinPixels, clamp01, over, paintPicture, smoothstep } from './skinPaint';

export const STROBE_TEXTURE_SIZE = 512;

// Outer ring first. `marks` sets the spin at which the ring stands still.
export const STROBE_RINGS: readonly { marks: number; inner: number; outer: number }[] = [
  { marks: 72, inner: 0.875, outer: 0.95 },
  { marks: 48, inner: 0.765, outer: 0.84 },
  { marks: 36, inner: 0.655, outer: 0.73 },
  { marks: 24, inner: 0.545, outer: 0.62 },
  { marks: 16, inner: 0.435, outer: 0.51 },
  { marks: 12, inner: 0.325, outer: 0.4 },
];
const LABEL_RADIUS = 0.27;

// Colours (sRGB 0-255). Third prototype (2026-12-04): the marks and label
// were near-white (236, 186) and stood out on the dark table; the user
// asked for darker whites that sit in a dark screen. The marks are now a
// mid grey (about 58 % of white), the label a darker grey.
const VINYL: Rgb = [14, 14, 17];
export const STROBE_MARK: Rgb = [148, 148, 144];
export const STROBE_LABEL: Rgb = [100, 99, 96];
const PRINT: Rgb = [20, 20, 22];
// Opacity of the fixed sheen bar across the grooves (was 0.16).
export const STROBE_SHEEN = 0.08;
const MARK = STROBE_MARK;
const LABEL = STROBE_LABEL;

// Spin (rad/s) at which a ring of `marks` stands still, for physics steps of
// `stepSeconds`. Also still at whole multiples of it.
export function strobeStillSpin(marks: number, stepSeconds: number) {
  return (2 * Math.PI) / (marks * stepSeconds);
}

export type StrobePictures = {
  pattern: SkinPixels;
  light: SkinPixels;
  ground: SkinPixels;
};

// `gloss` false (the Ball card's `Gloss` off) leaves out the sheen bar, the
// disc's only highlight.
export function strobePictures(size = STROBE_TEXTURE_SIZE, groundSize = 256, groundAround = 1.8, gloss = true): StrobePictures {
  const discRadius = size / 2 - 1;
  return {
    pattern: paintPicture(size, 1, true, (x, y, r, out) => paintRecord(x, y, r, discRadius, out)),
    light: paintPicture(size, 1, true, (x, y, r, out) => (gloss ? paintSheen(x, y, r, out) : undefined)),
    ground: paintPicture(groundSize, groundAround, false, (x, y, _r, out) => paintShadow(x, y, out)),
  };
}

function paintRecord(x: number, y: number, r: number, discRadius: number, out: Px) {
  // One texel, in disc radii, for soft edges.
  const texel = 1 / discRadius;
  if (r < LABEL_RADIUS + texel) {
    paintLabel(x, y, r, out);
    // The vinyl beyond the label's soft edge.
    const vinyl = smoothstep(LABEL_RADIUS - texel, LABEL_RADIUS + texel, r);
    over(out, VINYL, vinyl);
    return;
  }
  // Fine grooves: a faint ripple across the radius.
  const groove = 1 + 0.12 * Math.sin(r * 260);
  over(out, [VINYL[0] * groove, VINYL[1] * groove, VINYL[2] * groove], 1);
  const angle = Math.atan2(y, x);
  for (const ring of STROBE_RINGS) {
    const across = Math.min(r - ring.inner, ring.outer - r) / texel + 0.5;
    if (across <= 0) {
      continue;
    }
    // Marks fill half the ring; edges one texel soft along the circle.
    const turn = (angle / (2 * Math.PI)) * ring.marks;
    const frac = turn - Math.floor(turn);
    const fromMiddle = Math.min(Math.abs(frac - 0.25), 1 - Math.abs(frac - 0.25));
    const soft = ring.marks / (2 * Math.PI * Math.max(r, texel) * discRadius);
    const mark = clamp01((0.25 - fromMiddle) / soft + 0.5);
    over(out, MARK, mark * clamp01(across));
  }
}

// A plain grey label with one printed arc, so a slow turn shows too, and the
// spindle hole.
function paintLabel(x: number, y: number, r: number, out: Px) {
  over(out, LABEL, 1);
  const angle = Math.atan2(y, x);
  const arc = r > 0.15 && r < 0.21 && angle > -0.4 && angle < 1.9;
  if (arc) {
    over(out, PRINT, 0.9);
  }
  over(out, PRINT, 1 - smoothstep(0.02, 0.03, r));
}

// The light on grooves: a narrow bright bar along the light's direction
// through the centre (both sides), which stays while the record turns.
function paintSheen(x: number, y: number, r: number, out: Px) {
  const dirAngle = Math.atan2(-0.77, -0.64);
  const angle = Math.atan2(y, x);
  const facing = Math.abs(Math.cos(angle - dirAngle)) ** 40;
  const onVinyl = smoothstep(LABEL_RADIUS, LABEL_RADIUS + 0.06, r) * (1 - smoothstep(0.96, 1, r));
  over(out, [255, 255, 255], STROBE_SHEEN * facing * onVinyl);
}

// A flat disc casts a thin soft shadow just past its edge.
function paintShadow(x: number, y: number, out: Px) {
  const distance = Math.hypot(x - 0.06, y - 0.07);
  over(out, [0, 0, 0], 0.55 * (1 - smoothstep(0.92, 1.16, distance)));
}
