// Glass marbles for the Ball, drawn by code (spec `Proposed: the look of the
// Ball and dots: marble`, part 1). Pure: it fills RGBA pixel arrays and
// knows nothing of the DOM or Pixi, so it can be tested in Node.
//
// A marble is three pictures:
// - the pattern (glass and what is inside it), which turns with the Ball;
// - the light (rim shade, sheen, highlight, the glow of light passing
//   through), over it, which never turns;
// - the ground (the Ball's shadow on the table and the spot of coloured
//   light the glass gathers there), under it, which never turns either.
// Technique: docs/tech/marble-textures.md.
//
// Second prototype (2026-12-04): less white (the user found the first
// "pasted on", "floating" and "cheap"), coloured glass, a smaller and softer
// highlight, no white rim, and the ground picture.

import {
  type Px,
  type Rgb,
  type SkinPixels,
  mix,
  modulo,
  over,
  paintPicture,
  periodicNoise,
  scale,
  smoothstep,
} from './skinPaint';

export type MarbleName = 'swirl' | 'catseye' | 'onionskin';
export const MARBLE_NAMES: readonly MarbleName[] = ['swirl', 'catseye', 'onionskin'];

export const MARBLE_TEXTURE_SIZE = 512;
export const GROUND_TEXTURE_SIZE = 256;
// The ground picture's half-width in Ball radii: room for the shadow.
export const GROUND_AROUND = 1.8;

// The glass lens: 0 draws the inside flat; 1 as on a sphere, larger in the
// middle and squeezed toward the rim (`lensRadius`).
export const MARBLE_LENS = 1;

// The light, in the disc's own units (radius 1, y down). Upper left, like
// the flat Ball's highlight.
export const MARBLE_LIGHT = {
  // Direction toward the light, unit length.
  dirX: -0.64,
  dirY: -0.77,
  // Darkening that rises toward the rim (light bent away there).
  rimShade: 0.32,
  // Broad soft sheen on the lit side.
  sheen: 0.05,
  // The highlight: centre (in radii from the middle along the light
  // direction), half-lengths across and along, opacity. Small and soft: a
  // large hard white spot read as a sticker.
  highlightAt: 0.52,
  highlightLength: 0.184,
  highlightWidth: 0.106,
  highlight: 0.41,
  // A faint second reflection on the far side.
  backHighlight: 0.11,
  // Light passing through the glass gathers at the inner rim opposite the
  // highlight, in the glass's colour.
  glow: 0.55,
} as const;

// The ground: the shadow falls away from the light; the glass gathers light
// into a coloured spot at the shadow's far edge.
export const MARBLE_GROUND = {
  // Shadow centre, in radii from the Ball's centre, away from the light.
  shadowOffset: 0.38,
  shadow: 0.55,
  causticOffset: 0.88,
  causticRadius: 0.26,
  caustic: 0.5,
} as const;

type Glass = {
  tint: Rgb;
  // Opacity of the clear glass at the centre and at the rim.
  centre: number;
  rim: number;
  // The colour of the light the glass gathers (inner glow, table spot).
  caustic: Rgb;
};

type SwirlSpec = {
  kind: 'swirl';
  glass: Glass;
  // Radians the bands turn from the centre to the rim.
  twist: number;
  coreRadius: number;
  coreThreads: number;
  coreColor: Rgb;
  ribbons: readonly Rgb[];
  // A ribbon's half-width, as a share of the space between ribbons.
  ribbonWidth: number;
};

type CatsEyeSpec = {
  kind: 'catseye';
  glass: Glass;
  // Half-length and half-width of the eye, in radii.
  length: number;
  width: number;
  // Height of the S that the twist puts in the eye, in radii.
  curve: number;
  upper: Rgb;
  lower: Rgb;
};

type OnionskinSpec = {
  kind: 'onionskin';
  glass: Glass;
  twist: number;
  base: Rgb;
  panels: readonly Rgb[];
  // Streaks round the marble; how much of the base layer they cover.
  streaks: number;
  // Share of the finest streaks (three times as many, thinner) in the mix.
  fine: number;
  coverage: number;
};

type MarbleSpec = SwirlSpec | CatsEyeSpec | OnionskinSpec;

export const MARBLES: Record<MarbleName, MarbleSpec> = {
  // A divided-core swirl seen from its pole: a core of amber threads and
  // four ribbons, crimson and cobalt, twisted into a pinwheel, in teal glass.
  // Spun fast, core and ribbons blend into two rings, amber inside violet.
  swirl: {
    kind: 'swirl',
    glass: { tint: [40, 150, 150], centre: 0.05, rim: 0.28, caustic: [90, 230, 210] },
    twist: 2.6,
    coreRadius: 0.42,
    coreThreads: 10,
    coreColor: [246, 178, 64],
    ribbons: [
      [214, 34, 78],
      [44, 86, 226],
      [214, 34, 78],
      [44, 86, 226],
    ],
    ribbonWidth: 0.24,
  },
  // A cat's eye seen from the side: two blades meet at the axis and make an
  // almond, one cobalt, one amber, in pale green glass.
  catseye: {
    kind: 'catseye',
    glass: { tint: [70, 160, 120], centre: 0.05, rim: 0.28, caustic: [140, 240, 170] },
    length: 0.72,
    width: 0.24,
    curve: 0.09,
    upper: [30, 96, 230],
    lower: [244, 170, 30],
  },
  // An onionskin seen from its pole: an amber layer under a clear skin,
  // densely streaked in crimson and orange panels.
  onionskin: {
    kind: 'onionskin',
    glass: { tint: [170, 90, 40], centre: 0.12, rim: 0.42, caustic: [255, 170, 80] },
    twist: 2.2,
    base: [226, 160, 52],
    panels: [
      [206, 28, 64],
      [244, 112, 28],
      [182, 24, 92],
      [236, 136, 36],
    ],
    streaks: 32,
    fine: 0.12,
    coverage: 0.7,
  },
};

export type MarblePictures = {
  pattern: SkinPixels;
  light: SkinPixels;
  ground: SkinPixels;
};

// `gloss` false (the Ball card's `Gloss` off) leaves out the two white
// reflections; the rim shade, the glow, the broad sheen and the ground stay.
export function marblePictures(
  name: MarbleName,
  size = MARBLE_TEXTURE_SIZE,
  groundSize = GROUND_TEXTURE_SIZE,
  gloss = true,
): MarblePictures {
  const spec = MARBLES[name];
  return {
    pattern: paintPicture(size, 1, true, (x, y, r, out) => paintPattern(spec, x, y, r, out)),
    light: paintPicture(size, 1, true, (x, y, r, out) => paintLight(spec.glass.caustic, gloss, x, y, r, out)),
    ground: marbleGround(spec.glass.caustic, groundSize),
  };
}

// The ground under a marble: its shadow, and with `caustic` the spot of
// light its glass gathers in that colour. Null: the shadow alone, for a
// skin tinted by a palette, whose glass has no colour of its own.
export function marbleGround(caustic: Rgb | null, groundSize = GROUND_TEXTURE_SIZE) {
  return paintPicture(groundSize, GROUND_AROUND, false, (x, y, _r, out) => paintGround(caustic, x, y, out));
}

// Where a point seen at `r` (radius 1 at the rim) lies inside the glass:
// through a sphere the middle is magnified and the rim squeezed.
export function lensRadius(r: number, lens = MARBLE_LENS) {
  const sphere = (Math.asin(Math.min(Math.max(r, 0), 1)) * 2) / Math.PI;
  return r + (sphere - r) * lens;
}

function paintPattern(spec: MarbleSpec, x: number, y: number, r: number, out: Px) {
  // Clear glass first, thicker toward the rim.
  const { glass } = spec;
  over(out, glass.tint, glass.centre + (glass.rim - glass.centre) * r ** 3);

  const rho = lensRadius(r);
  const angle = Math.atan2(y, x);
  // What is deep inside looks darker near the rim, through more glass.
  const depth = 1 - 0.35 * r ** 3;
  if (spec.kind === 'swirl') {
    paintSwirl(spec, rho, angle, depth, out);
  } else if (spec.kind === 'catseye') {
    const k = r > 0 ? rho / r : 1;
    paintCatsEye(spec, x * k, y * k, depth, out);
  } else {
    paintOnionskin(spec, rho, angle, depth, out);
  }
}

function paintSwirl(spec: SwirlSpec, rho: number, angle: number, depth: number, out: Px) {
  // Core: fine amber threads, twisted, fading out at the core's edge.
  const coreMask = 1 - smoothstep(spec.coreRadius * 0.75, spec.coreRadius, rho);
  if (coreMask > 0) {
    const turned = angle - spec.twist * rho * 1.3;
    const thread = bandDistance(turned, spec.coreThreads);
    const line = 1 - smoothstep(0.14, 0.32, thread);
    // The threads meet in a knot at the pole.
    const knot = 1 - smoothstep(0.03, 0.1, rho);
    over(out, scale(spec.coreColor, depth), Math.max(line * 0.8, knot * 0.85) * coreMask);
  }
  // Ribbons: near the surface, from the core outward, in front of it.
  const reach = smoothstep(0.22, 0.44, rho);
  if (reach > 0) {
    const count = spec.ribbons.length;
    const turned = angle - spec.twist * rho;
    const slot = turned / ((2 * Math.PI) / count);
    const which = modulo(Math.floor(slot), count);
    const offset = Math.abs(slot - Math.floor(slot) - 0.5) * 2;
    const ribbon = 1 - smoothstep(spec.ribbonWidth - 0.06, spec.ribbonWidth + 0.04, offset);
    if (ribbon > 0) {
      // Each ribbon is a round cane: brighter along its middle, deeper at
      // its edges (no white edge).
      const across = offset / spec.ribbonWidth;
      const shade = 1.08 - 0.4 * across * across;
      over(out, scale(spec.ribbons[which], shade * depth), ribbon * reach * 0.9);
    }
  }
}

function paintCatsEye(spec: CatsEyeSpec, x: number, y: number, depth: number, out: Px) {
  const along = x / spec.length;
  if (Math.abs(along) >= 1) {
    return;
  }
  // The twist bends the eye into a soft S.
  const middle = spec.curve * Math.sin(Math.PI * along);
  const half = spec.width * (1 - along * along) ** 0.85;
  const across = (y - middle) / half;
  const blade = 1 - smoothstep(0.8, 1, Math.abs(across));
  if (blade <= 0) {
    return;
  }
  // Each blade is a little lighter at its outer edge, where it is thinnest.
  const colour = across < 0 ? spec.upper : spec.lower;
  const shaded = mix(colour, scale(colour, 1.25), Math.abs(across) ** 2);
  // A darker seam where the blades meet at the axis.
  const seam = 1 - 0.35 * (1 - smoothstep(0.02, 0.12, Math.abs(across)));
  over(out, scale(shaded, seam * depth), blade * 0.92);
}

function paintOnionskin(spec: OnionskinSpec, rho: number, angle: number, depth: number, out: Px) {
  // The base layer just under the skin covers everything.
  over(out, scale(spec.base, depth), 0.88);
  const turned = angle - spec.twist * rho;
  const count = spec.panels.length;
  const slot = turned / ((2 * Math.PI) / count);
  const which = modulo(Math.floor(slot), count);
  // Neighbouring panels blend over a short stretch round each border.
  const into = slot - Math.floor(slot);
  const panel = into < 0.5
    ? mix(spec.panels[which], spec.panels[modulo(which - 1, count)], 0.5 * (1 - smoothstep(0, 0.12, into)))
    : mix(spec.panels[which], spec.panels[(which + 1) % count], 0.5 * smoothstep(0.88, 1, into));
  // Streaks: stretched along the spiral, fine across it.
  const around = (turned / (2 * Math.PI)) * spec.streaks;
  const streak = periodicNoise(around, rho * 3.5, spec.streaks);
  const fine = periodicNoise(around * 3, rho * 9 + 17, spec.streaks * 3);
  const value = streak * (1 - spec.fine) + fine * spec.fine;
  const amount = smoothstep(1 - spec.coverage - 0.12, 1 - spec.coverage + 0.12, value);
  // Close to the pole the streaks run together into a mottled knot.
  const pole = smoothstep(0.02, 0.14, rho);
  over(out, scale(panel, depth), (amount * pole + (1 - pole) * 0.6) * 0.95);
}

function paintLight(caustic: Rgb, gloss: boolean, x: number, y: number, r: number, out: Px) {
  const light = MARBLE_LIGHT;
  over(out, [0, 0, 0], light.rimShade * smoothstep(0.55, 1, r) ** 2);
  // Along the light: +1 toward the highlight, -1 away from it.
  const toward = x * light.dirX + y * light.dirY;
  // Across the light, for the highlight's long axis.
  const side = -x * light.dirY + y * light.dirX;

  // Glow: light through the glass, at the inner rim away from the light.
  const glowRing = Math.exp(-(((r - 0.78) / 0.14) ** 2));
  const glowSide = smoothstep(0.1, 0.9, -toward / Math.max(r, 1e-6));
  over(out, caustic, light.glow * glowRing * glowSide);

  // Sheen: a broad soft brightening on the lit side.
  const sheenDistance = Math.hypot(x - light.dirX * 0.35, y - light.dirY * 0.35);
  over(out, [255, 255, 255], light.sheen * Math.exp(-((sheenDistance / 0.4) ** 2)));

  if (!gloss) {
    return;
  }
  // Highlight: a small soft ellipse, long across the light.
  const along = (toward - light.highlightAt) / light.highlightWidth;
  const across = side / light.highlightLength;
  const spot = Math.hypot(along, across);
  over(out, [255, 255, 255], light.highlight * (1 - smoothstep(0.35, 1, spot)));

  // A small second reflection opposite.
  const back = Math.hypot(toward + 0.62, side * 1.4) / 0.06;
  over(out, [255, 255, 255], light.backHighlight * (1 - smoothstep(0.3, 1, back)));
}

function paintGround(caustic: Rgb | null, x: number, y: number, out: Px) {
  const ground = MARBLE_GROUND;
  const { dirX, dirY } = MARBLE_LIGHT;
  // Shadow: a soft disc pushed away from the light, a little longer that way.
  const sx = x + dirX * ground.shadowOffset;
  const sy = y + dirY * ground.shadowOffset;
  const along = sx * dirX + sy * dirY;
  const side = -sx * dirY + sy * dirX;
  const distance = Math.hypot(along / 1.15, side);
  over(out, [0, 0, 0], ground.shadow * (1 - smoothstep(0.5, 1.2, distance)));
  if (!caustic) {
    return;
  }
  // Caustic: the glass gathers light into a spot at the shadow's far edge.
  const cx = x + dirX * ground.causticOffset;
  const cy = y + dirY * ground.causticOffset;
  const spot = Math.hypot(cx, cy) / ground.causticRadius;
  over(out, caustic, ground.caustic * Math.exp(-spot * spot));
}

// Distance from `angle` to the nearest of `count` evenly spaced bands, from 0
// on a band to 1 halfway between two.
function bandDistance(angle: number, count: number) {
  const slot = angle / ((2 * Math.PI) / count);
  return Math.abs(slot - Math.floor(slot) - 0.5) * 2;
}
