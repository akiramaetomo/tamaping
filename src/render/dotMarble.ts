// Small glass marbles for the dots (spec `Proposed: marble for the dots`),
// drawn by code. Pure: it fills RGBA pixel arrays and knows nothing of the
// DOM or Pixi, so it can be tested in Node.
//
// A default dot is 16 px across, where the Ball's threads and streaks fall
// below a pixel. So these are their own, simpler designs: the glass's dark
// rim, a highlight, a coloured core and one or two large features whose turn
// can be seen. Technique: docs/tech/marble-textures.md, `Drawing Small`.
//
// Two pictures per design, as on the Ball, without the ground:
// - the pattern, which turns with the dot;
// - the light, over it, which never turns.
//
// Two colour ways (`?pskincolor=`):
// - `tint` (way A): the pattern in greys only; the renderer multiplies it by
//   the dot's palette colour, so white reads as the dot's colour and grey as
//   a darker shade of it;
// - `own` (way B): the colours of the Ball's marble of the same name, in
//   less green glass. `glass` has no way B (its green glass and amber core
//   looked like an eyeball, user 2026-12-06): it is always drawn in way A.
//
// Round 2 (2026-12-06): edges are about 1.5 texels wide, not a share of the
// radius (the first round looked blurred); a fainter, larger highlight
// toward the upper left; the cat's eye bends into an S.
// Round 3 (2026-12-06): pictures painted at the drawn size; the highlight
// further out (0.6 of the radius); `?pgloss=off` leaves the gloss out; a
// soft arc of light along the lower-right rim, in the same light picture.
// `strobe` (2026-12-06): the Ball's strobe disc made simple: a flat disc,
// not glass, with two rings of few, broad marks (spec `Proposed: one skin
// vocabulary for the Ball and the dots`). A ring of `n` marks stands still
// to the eye when the dot turns 1/n of a turn per physics step (1/60 s);
// see `strobeDisc.ts`. Measured headless (2026-12-06): a dot the Ball has
// just pushed turns about 1 turn a second (the fastest 1 %: 3 to 8), so
// the effect shows on the few dots spun fast, not on the whole crowd.
// `onionskin` (2026-12-06): the Ball's onionskin made simple: a layer of
// four broad panels twisted into a spiral under a clear skin, a few broad
// streaks in each; the panels differ in shade, so the turn reads at 16 px.

import { MARBLES, lensRadius } from './marble';
import { type Px, type Rgb, type SkinPixels, mix, over, paintPicture, scale, smoothstep } from './skinPaint';

export type DotMarbleName = 'glass' | 'swirl' | 'catseye' | 'onionskin' | 'strobe';
export const DOT_MARBLE_NAMES: readonly DotMarbleName[] = ['glass', 'swirl', 'catseye', 'onionskin', 'strobe'];
export type DotMarbleColor = 'tint' | 'own';

// The size the pictures are first painted at; the renderer repaints them at
// the size the dots are drawn (`dotMarbleTextureSize`).
export const DOT_MARBLE_TEXTURE_SIZE = 128;

// Picture sizes, a factor of about 1.41 apart, up to 512 texels.
export const DOT_MARBLE_TEXTURE_SIZES: readonly number[] = [32, 46, 64, 90, 128, 182, 256, 362, 512];

// The picture size for a dot drawn `devicePixels` across: the smallest step
// at least twice that. The GPU, picking the nearest mip level, then draws
// from the level one below the picture, which has 1 to 1.41 texels per
// device pixel, never fewer: a picture with fewer texels than pixels is
// magnified and looks soft (round 2 still did, user 2026-12-06).
// Technique: docs/tech/marble-textures.md, `Drawing Small`.
export function dotMarbleTextureSize(devicePixels: number) {
  const wanted = 2 * devicePixels;
  return DOT_MARBLE_TEXTURE_SIZES.find((size) => size >= wanted) ?? DOT_MARBLE_TEXTURE_SIZES[DOT_MARBLE_TEXTURE_SIZES.length - 1];
}

// Width of every drawn edge, in texels. The mipmaps smooth small sizes.
const EDGE_TEXELS = 1.5;

// The named knobs, in the disc's own units (radius 1). Tuned by eye.
export const DOT_MARBLE = {
  // `glass`: the bright core's radius and opacity.
  coreRadius: 0.38,
  core: 0.95,
  // `swirl`: the small core between the ribbons.
  swirlCoreRadius: 0.2,
  // `swirl`: a ribbon's half-width as a share of the space between the two
  // ribbons, and the radians they turn from the centre to the rim.
  ribbonWidth: 0.34,
  twist: 1.4,
  // `catseye`: the eye's half-length and half-width, and how far the twist
  // bends its middle line into an S (as on the Ball's cat's eye).
  eyeLength: 0.8,
  eyeWidth: 0.34,
  eyeTwist: 0.14,
  // The glass's opacity at the centre and at the rim (the dark rim that
  // still reads at 16 px).
  glassCentre: 0.45,
  glassRim: 0.95,
  // Way B: how far the glass's colour is taken toward grey (0: the Ball's
  // glass; 1: grey), so the green does not stand out.
  glassGrey: 0.55,
  // The light layer: darkening toward the rim; the highlight's opacity, its
  // centre's distance from the middle toward the upper left, and its
  // half-axes along and across that direction; and (way B only) the glow
  // of light through the glass.
  rimShade: 0.35,
  highlight: 0.3,
  highlightAt: 0.6,
  // Round 4 (user, 2026-12-06): highlight and arc both 75 % of round 3's
  // size (half-axes 0.28 / 0.42, arc width 0.13, full span).
  highlightAlong: 0.21,
  highlightAcross: 0.315,
  // A soft arc of light along the inner rim opposite the highlight (lower
  // right), part of the gloss, shaped as the Ball's glow: its opacity, its
  // distance from the middle, its soft width across (a Gaussian), and its
  // length round the rim as a share of the round-3 arc (which faded out
  // about 84 degrees either side of the lower-right diagonal).
  rimArc: 0.22,
  rimArcAt: 0.78,
  rimArcWidth: 0.0975,
  rimArcSpan: 0.75,
  glow: 0.25,
  // `onionskin`: the radians the panels turn from the centre to the rim,
  // the broad streaks in each panel, how much of the glass the panel layer
  // covers, and (way B) how far a streak is taken toward white. The
  // streaks first darkened (by 0.22), which read as black lines (user,
  // 2026-12-06); now they are lighter lines in the panel's own colour.
  onionTwist: 1.6,
  onionStreaks: 3,
  onionCover: 0.92,
  onionStreakLight: 0.22,
  // `onionskin` in way A (user, 2026-12-06: the dark panels and streaks
  // looked wrong; whiter, in the dot's own hue): the milk, white drawn over
  // the tinted panels and turning with them. Its opacity on each panel, in
  // order (two milky panels of different strength, so a half turn still
  // changes the picture), how much the streaks thin it on a milky panel,
  // and the faint milky streaks on a coloured one.
  onionMilk: [0, 0.55, 0, 0.42],
  onionMilkThin: 0.4,
  onionMilkStreak: 0.1,
  // `strobe`: the rings of marks, outer first, in disc radii: `marks` sets
  // the spin at which a ring stands still (60 / marks turns a second at a
  // 60 Hz physics step: 12 marks at 5, 8 at 7.5). 12 is about the most a
  // 16 px dot shows as separate marks. Each mark fills `markShare` of its
  // slot round the ring.
  strobeRings: [
    { marks: 12, inner: 0.6, outer: 0.88 },
    { marks: 8, inner: 0.3, outer: 0.5 },
  ],
  markShare: 0.5,
  // The label in the middle, and the strength of the fixed sheen bar (the
  // disc's gloss).
  labelRadius: 0.18,
  strobeSheen: 0.14,
} as const;

// The light comes from the upper left, on the diagonal.
const LIGHT_X = -Math.SQRT1_2;
const LIGHT_Y = -Math.SQRT1_2;

// Greys for way A: white takes the dot's colour in full. The glass is
// fairly light: darker glass vanished on the dark table and the dot read as
// a smaller spot, not a round marble.
const GREY_GLASS: Rgb = [150, 150, 150];
const GREY_GLASS_RIM: Rgb = [110, 110, 110];
const WHITE: Rgb = [255, 255, 255];
const GREY_BLADE: Rgb = [165, 165, 165];

type Palette = {
  // `strobe`: the disc is `glass`, the marks `first`, the label `core`.
  // `onionskin`: the panels are `panels`, in order round the dot.
  panels?: readonly Rgb[];
  glass: Rgb;
  glassRim: Rgb;
  core: Rgb;
  // Swirl: the two ribbons. Cat's eye: the two blades.
  first: Rgb;
  second: Rgb;
  // The light gathered by the glass (way B's glow).
  caustic: Rgb | null;
};

// The colour way actually drawn: `glass` has no way B.
export function dotMarbleColorFor(name: DotMarbleName, color: DotMarbleColor): DotMarbleColor {
  return name === 'glass' ? 'tint' : color;
}

function greyer(colour: Rgb, amount: number): Rgb {
  const grey = 0.3 * colour[0] + 0.59 * colour[1] + 0.11 * colour[2];
  return mix(colour, [grey, grey, grey], amount);
}

// The strobe disc's colours. Way A: a mid-dark grey disc (it takes the dot's
// colour darkened) with white marks (the dot's colour in full). Way B: the
// Ball's strobe greys, the disc lighter than the Ball's near-black vinyl, so
// a 16 px dot does not vanish on the dark table.
const STROBE_TINT: Palette = {
  glass: [78, 78, 78], glassRim: [78, 78, 78], core: [170, 170, 170], first: WHITE, second: WHITE, caustic: null,
};
const STROBE_OWN: Palette = {
  glass: [40, 40, 45], glassRim: [40, 40, 45], core: [100, 99, 96], first: [148, 148, 144], second: [148, 148, 144], caustic: null,
};

function palette(name: DotMarbleName, color: DotMarbleColor): Palette {
  if (name === 'strobe') {
    return color === 'tint' ? STROBE_TINT : STROBE_OWN;
  }
  if (name === 'onionskin') {
    return onionskinPalette(color);
  }
  if (dotMarbleColorFor(name, color) === 'tint') {
    return {
      glass: GREY_GLASS,
      glassRim: GREY_GLASS_RIM,
      core: WHITE,
      first: WHITE,
      second: name === 'catseye' ? GREY_BLADE : WHITE,
      caustic: null,
    };
  }
  const glassOf = (tint: Rgb) => greyer(tint, DOT_MARBLE.glassGrey);
  if (name === 'catseye') {
    const spec = MARBLES.catseye;
    if (spec.kind !== 'catseye') {
      throw new Error('catseye spec expected');
    }
    return {
      glass: glassOf(spec.glass.tint),
      glassRim: scale(glassOf(spec.glass.tint), 0.7),
      core: spec.lower,
      first: spec.upper,
      second: spec.lower,
      caustic: greyer(spec.glass.caustic, DOT_MARBLE.glassGrey),
    };
  }
  const spec = MARBLES.swirl;
  if (spec.kind !== 'swirl') {
    throw new Error('swirl spec expected');
  }
  return {
    glass: glassOf(spec.glass.tint),
    glassRim: scale(glassOf(spec.glass.tint), 0.7),
    core: spec.coreColor,
    first: spec.ribbons[0],
    second: spec.ribbons[1],
    caustic: greyer(spec.glass.caustic, DOT_MARBLE.glassGrey),
  };
}

// Way A: panels in the dot's colour, the milky ones a lighter grey under
// the milk (`DOT_MARBLE.onionMilk`), so they still show on a white dot; no
// dark panels or dark streaks (they looked like dirt, user 2026-12-06).
// Way B: the Ball's onionskin, its glass taken toward grey as for the other
// designs.
const ONION_GREYS: readonly Rgb[] = [[255, 255, 255], [200, 200, 200], [240, 240, 240], [210, 210, 210]];

function onionskinPalette(color: DotMarbleColor): Palette {
  if (color === 'tint') {
    return { glass: GREY_GLASS, glassRim: GREY_GLASS_RIM, core: WHITE, first: WHITE, second: WHITE, panels: ONION_GREYS, caustic: null };
  }
  const spec = MARBLES.onionskin;
  if (spec.kind !== 'onionskin') {
    throw new Error('onionskin spec expected');
  }
  const glass = greyer(spec.glass.tint, DOT_MARBLE.glassGrey);
  return {
    glass,
    glassRim: scale(glass, 0.7),
    core: spec.base,
    first: spec.panels[0],
    second: spec.panels[1],
    panels: spec.panels,
    caustic: greyer(spec.glass.caustic, DOT_MARBLE.glassGrey),
  };
}

// `milk`: white over the tinted pattern, turning with it and never tinted
// (only `onionskin` in way A; null otherwise). A tint can only darken the
// greys, so white that stays white needs a picture of its own.
export type DotMarblePictures = { pattern: SkinPixels; milk: SkinPixels | null; light: SkinPixels };

// The glass set apart from the body (spec `Glass: the glass apart from the
// body`; technique: docs/tech/marble-textures.md, `Clear Glass`). `density`: 0 clear, 1 opaque. `edge`: what is left of the
// rim as the glass clears: `dark` the dense rim of every marble so far,
// `faint` nearly nothing (the dots', user 2026-12-16), `bright` a soft light
// ring in the dot's colour. All three can be seen on `glass-samples.html`.
export type GlassEdge = 'dark' | 'faint' | 'bright';
export type GlassLook = { density: number; edge: GlassEdge };
export const DOT_GLASS_EDGE: GlassEdge = 'faint';

// The rim of fully clear glass: its opacity, where it starts (in radii), how
// far its colour is taken toward white, and the black shade over it.
export const CLEAR_EDGES = {
  faint: { rim: 0.22, from: 0.74, light: 0.35, shade: 0.04 },
  bright: { rim: 0.55, from: 0.74, light: 0.6, shade: 0 },
} as const;

type GlassBody = { centre: number; rim: number; from: number; light: number; shade: number };

// Opaque glass is the same for every edge; the clear one takes the edge's
// values, straight lines between.
function glassBody(glass: GlassLook | null): GlassBody {
  const knobs = DOT_MARBLE;
  const full = { rim: knobs.glassRim, from: 0.45, light: 0, shade: knobs.rimShade };
  if (!glass) {
    return { centre: knobs.glassCentre, ...full };
  }
  const centre = glass.density;
  const clear = glass.edge === 'dark' ? full : CLEAR_EDGES[glass.edge];
  const between = (key: keyof typeof full) => clear[key] + (full[key] - clear[key]) * centre;
  return { centre, rim: Math.max(between('rim'), centre), from: between('from'), light: between('light'), shade: between('shade') };
}

// `gloss` false leaves the white highlight and the rim arc out of the
// light; the rim shade and way B's glow stay. `solid` (0 to 1) fills the
// glass: at 1 the pattern has no clear part left (the Particles' `Opacity`
// at 100%); its colours stay. `glass`: the glass's own density
// and edge (the dots' `Glass`); null: as in `DOT_MARBLE` (the Ball).
export function dotMarblePictures(
  name: DotMarbleName,
  color: DotMarbleColor,
  size = DOT_MARBLE_TEXTURE_SIZE,
  gloss = true,
  solid = 0,
  glass: GlassLook | null = null,
): DotMarblePictures {
  const body = glassBody(glass);
  const colours = palette(name, color);
  // Half an edge's width in disc radii (paintPicture leaves one texel of
  // border, so the disc is size / 2 - 1 texels in radius).
  const edge = (EDGE_TEXELS / 2) / (size / 2 - 1);
  const light = name === 'strobe'
    ? (x: number, y: number, r: number, out: Px) => paintStrobeLight(gloss, x, y, r, out)
    : (x: number, y: number, r: number, out: Px) => paintLight(colours.caustic, gloss, body.shade, x, y, r, out);
  const milky = name === 'onionskin' && color === 'tint';
  return {
    pattern: paintPicture(size, 1, true, (x, y, r, out) => {
      paintPattern(name, colours, edge, body, x, y, r, out);
      out.a += (1 - out.a) * solid;
    }),
    milk: milky
      ? paintPicture(size, 1, true, (x, y, r, out) => paintOnionMilk(lensRadius(r), Math.atan2(y, x), edge, out))
      : null,
    light: paintPicture(size, 1, true, light),
  };
}

// The strobe disc is flat: a little shade at its edge, and with the gloss
// a narrow sheen bar across it toward the light, as on the Ball's disc.
function paintStrobeLight(gloss: boolean, x: number, y: number, r: number, out: Px) {
  over(out, [0, 0, 0], 0.25 * smoothstep(0.8, 1, r) ** 2);
  if (!gloss) {
    return;
  }
  const side = -x * LIGHT_Y + y * LIGHT_X;
  const bar = Math.exp(-((side / 0.12) ** 2));
  const onDisc = smoothstep(DOT_MARBLE.labelRadius, DOT_MARBLE.labelRadius + 0.08, r) * (1 - smoothstep(0.9, 1, r));
  over(out, [255, 255, 255], DOT_MARBLE.strobeSheen * bar * onDisc);
}

// 1 inside a boundary, 0 outside, over an edge `2 * edge` wide; `distance`
// is how far outside the boundary the point is (negative inside).
function inside(distance: number, edge: number) {
  return 1 - smoothstep(-edge, edge, distance);
}

function paintPattern(name: DotMarbleName, colours: Palette, edge: number, glass: GlassBody, x: number, y: number, r: number, out: Px) {
  const knobs = DOT_MARBLE;
  if (name === 'strobe') {
    paintStrobe(colours, edge, x, y, r, out);
    return;
  }
  // The glass, darker and thicker toward the rim (a gradient, not an edge).
  const rimward = smoothstep(glass.from, 1, r);
  const rimColour = mix(colours.glassRim, WHITE, glass.light);
  over(out, mix(colours.glass, rimColour, rimward), glass.centre + (glass.rim - glass.centre) * rimward * rimward);
  const rho = lensRadius(r);
  if (name === 'glass') {
    paintCore(colours.core, rho, knobs.coreRadius, edge, out);
  } else if (name === 'swirl') {
    paintRibbons(colours, rho, Math.atan2(y, x), edge, out);
    paintCore(colours.core, rho, knobs.swirlCoreRadius, edge, out);
  } else if (name === 'onionskin') {
    paintOnionPanels(colours, rho, Math.atan2(y, x), edge, out);
  } else {
    const k = r > 0 ? rho / r : 1;
    paintEye(colours, x * k, y * k, edge, out);
  }
}

// A flat disc with rings of marks round a label; no glass, so no lens.
function paintStrobe(colours: Palette, edge: number, x: number, y: number, r: number, out: Px) {
  const knobs = DOT_MARBLE;
  over(out, colours.glass, 1);
  over(out, colours.core, inside(r - knobs.labelRadius, edge));
  const angle = Math.atan2(y, x);
  for (const ring of knobs.strobeRings) {
    const band = inside(ring.inner - r, edge) * inside(r - ring.outer, edge);
    if (band <= 0) {
      continue;
    }
    // Distance outside the mark's sides, in radii along the circle.
    const slot = angle / ((2 * Math.PI) / ring.marks);
    const offset = Math.abs(slot - Math.floor(slot) - 0.5);
    const distance = (offset - knobs.markShare / 2) * ((2 * Math.PI) / ring.marks) * r;
    over(out, colours.first, band * inside(distance, edge));
  }
}

// Where a point lies among `count` spiral panels: the panel, its
// neighbour across the nearer border and how far toward it the point
// blends (borders soft over half an edge's width each side, measured round
// the circle), how far across the panel it is, and its streak (1 in the
// middle of a streak, 0 between).
function onionPlace(rho: number, angle: number, count: number, edge: number) {
  const knobs = DOT_MARBLE;
  const slot = ((angle - knobs.onionTwist * rho) / (2 * Math.PI)) * count;
  const which = ((Math.floor(slot) % count) + count) % count;
  const into = slot - Math.floor(slot);
  const width = (2 * Math.PI * Math.max(rho, 0.05)) / count;
  const blend = Math.min(1, edge / width);
  const next = into > 0.5 ? (which + 1) % count : (which + count - 1) % count;
  const toBorder = into > 0.5 ? 1 - into : into;
  return {
    which,
    next,
    toNext: 0.5 * (1 - smoothstep(0, blend, toBorder)),
    streak: 0.5 + 0.5 * Math.cos(into * 2 * Math.PI * knobs.onionStreaks),
    // Near the pole the panels run together.
    pole: smoothstep(0.02, 0.16, rho),
  };
}

// The panel layer under the clear skin: broad spiral panels whose borders
// are soft over a few texels. In way B each has a few broad, faint, lighter
// streaks; in way A the streaks are in the milk instead.
function paintOnionPanels(colours: Palette, rho: number, angle: number, edge: number, out: Px) {
  const knobs = DOT_MARBLE;
  const panels = colours.panels ?? [colours.first, colours.second];
  const place = onionPlace(rho, angle, panels.length, edge);
  const panel = mix(panels[place.which], panels[place.next], place.toNext);
  const light = colours.panels === ONION_GREYS ? 0 : knobs.onionStreakLight * place.streak;
  const colour = mix(panel, WHITE, light);
  const depth = 1 - 0.3 * rho ** 3;
  over(out, scale(mix(colours.core, colour, place.pole), depth), knobs.onionCover);
}

// Way A's milk: white over the milky panels, thinned along their streaks,
// and faint milky streaks on the coloured panels; toward the pole an even
// mean, where the panels run together. Seen through less of it near the
// rim, as the panels are.
function paintOnionMilk(rho: number, angle: number, edge: number, out: Px) {
  const knobs = DOT_MARBLE;
  const milks: readonly number[] = knobs.onionMilk;
  const place = onionPlace(rho, angle, milks.length, edge);
  const panel = milks[place.which] + (milks[place.next] - milks[place.which]) * place.toNext;
  const streaked = panel * (1 - knobs.onionMilkThin * place.streak) + knobs.onionMilkStreak * place.streak;
  const mean = milks.reduce((sum, milk) => sum + milk, 0) / milks.length;
  const depth = 1 - 0.3 * rho ** 3;
  over(out, WHITE, (mean + (streaked - mean) * place.pole) * depth * knobs.onionCover);
}

// A bright disc in the middle.
function paintCore(colour: Rgb, rho: number, radius: number, edge: number, out: Px) {
  over(out, colour, DOT_MARBLE.core * inside(rho - radius, edge));
}

// Two broad ribbons twisted into a pinwheel; each a round cane, brighter
// along its middle.
function paintRibbons(colours: Palette, rho: number, angle: number, edge: number, out: Px) {
  const reach = smoothstep(0.08, 0.22, rho);
  if (reach <= 0) {
    return;
  }
  const { ribbonWidth: width, twist } = DOT_MARBLE;
  const slot = (angle - twist * rho) / Math.PI;
  const which = ((Math.floor(slot) % 2) + 2) % 2;
  const offset = Math.abs(slot - Math.floor(slot) - 0.5) * 2;
  // Distance outside the ribbon's edge, in radii: an offset of 1 is a
  // quarter turn round the circle at this radius, and the twist makes the
  // band cross the circle at a slant, which narrows it.
  const distance = ((offset - width) * (Math.PI / 2) * rho) / Math.hypot(1, twist * rho);
  const ribbon = inside(distance, edge);
  if (ribbon <= 0) {
    return;
  }
  const across = Math.min(offset / width, 1);
  const shade = 1 - 0.3 * across * across;
  // Deeper toward the rim, seen through more glass.
  const depth = 1 - 0.3 * rho ** 3;
  over(out, scale(which === 0 ? colours.first : colours.second, shade * depth), ribbon * reach * 0.95);
}

// The almond of two blades, one on each side of a middle line that the
// twist bends into a soft S, as on the Ball's cat's eye.
function paintEye(colours: Palette, x: number, y: number, edge: number, out: Px) {
  const along = x / DOT_MARBLE.eyeLength;
  if (Math.abs(along) >= 1) {
    return;
  }
  const middle = DOT_MARBLE.eyeTwist * Math.sin(Math.PI * along);
  const half = DOT_MARBLE.eyeWidth * (1 - along * along) ** 0.85;
  const offset = y - middle;
  const blade = inside(Math.abs(offset) - half, edge);
  if (blade <= 0) {
    return;
  }
  const across = offset / half;
  const colour = across < 0 ? colours.first : colours.second;
  // A darker seam where the blades meet.
  const seam = 1 - 0.3 * inside(Math.abs(offset) - 0.04, edge);
  over(out, scale(colour, seam), blade * 0.95);
}

function paintLight(caustic: Rgb | null, gloss: boolean, shade: number, x: number, y: number, r: number, out: Px) {
  const knobs = DOT_MARBLE;
  over(out, [0, 0, 0], shade * smoothstep(0.55, 1, r) ** 2);
  const toward = x * LIGHT_X + y * LIGHT_Y;
  const side = -x * LIGHT_Y + y * LIGHT_X;
  if (caustic) {
    const ring = Math.exp(-(((r - 0.75) / 0.16) ** 2));
    const away = smoothstep(0.1, 0.9, -toward / Math.max(r, 1e-6));
    over(out, caustic, knobs.glow * ring * away);
  }
  if (!gloss) {
    return;
  }
  // The highlight: faint and broad, toward the upper left.
  const spot = Math.hypot((toward - knobs.highlightAt) / knobs.highlightAlong, side / knobs.highlightAcross);
  over(out, [255, 255, 255], knobs.highlight * (1 - smoothstep(0.45, 1, spot)));
  // The arc: light leaving the glass at the far side, a soft band along the
  // inner rim to the lower right, fading round toward the sides (as the
  // Ball's glow; a sharp thin line looked hard, user 2026-12-06).
  const across = Math.exp(-(((r - knobs.rimArcAt) / knobs.rimArcWidth) ** 2));
  // The angle from the lower-right diagonal, stretched so the arc is
  // `rimArcSpan` of its round-3 length.
  const off = Math.acos(Math.max(-1, Math.min(1, -toward / Math.max(r, 1e-6))));
  const along = smoothstep(0.1, 0.9, Math.cos(Math.min(Math.PI, off / knobs.rimArcSpan)));
  over(out, [255, 255, 255], knobs.rimArc * along * across);
}
