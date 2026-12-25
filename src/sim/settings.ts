import { GRAVITY_CORE_RADIUS_DEFAULT } from './gravityCore';
import { DEFAULT_BALL_KOI, DEFAULT_KOI, type KoiCoat } from './koi';
import { volumeFromDb } from './voiceVolume';

export type CollisionMode = 'independence-overlapping' | 'collision-physical';
export type ParticlePalette =
  | 'blue'
  | 'green'
  | 'yellow'
  | 'red'
  | 'pink'
  | 'orange'
  | 'white'
  | 'pastel'
  | 'colorful';
export type ParticleGlowMode =
  | 'gold'
  | 'white'
  | 'cyan'
  | 'pink'
  | 'red'
  | 'green'
  | 'rainbow';
export type BallPalette =
  | 'black'
  | 'blue'
  | 'green'
  | 'yellow'
  | 'red'
  | 'pink'
  | 'orange'
  | 'white';
export type ControlBallMode = 'persistent' | 'touch';
export type DotCombiMode = 'off' | 'velocity';
export type GravityMode = 'none' | 'gravity' | 'antigravity';
// `Tilt` (Mode card, 2026-12-11): the table tilted. `fixed` pulls toward
// the bottom of the screen; `device` (stage 2, 2026-12-13) by the device's
// own tilt, read from its accelerometer.
export type TiltMode = 'off' | 'fixed' | 'device';
export type OverlapEngine = 'rapier' | 'js';
// How the TS overlap engine meets a dot the Ball reaches within a step:
// `impact` moves the Ball from impact to impact (default since
// 2026-11-27); `surface` stops the Ball there (the 2026-11-22 contact,
// `?bc=surface`). The 0.3.0 contact `sink` (`?bc=sink`) was removed on
// 2026-12-07.
export type OverlapBallContact = 'surface' | 'impact';
// How a packed crowd enters `Physical collision`: `rest` (covered dots rest
// and flow out, default) or `held` (the 2026-11-20 entry, `?entry=held`).
export type PhysicalEntryMode = 'rest' | 'held';
// How dot Rays are drawn: `mesh` (default) hugs each X; `quad` paints a
// whole square sprite per dot (0.3.0 and before, `?rays=quad`). Both look
// the same; `mesh` paints about a third of the pixels.
export type RayDrawing = 'mesh' | 'quad';
export type WallPress = 'on' | 'accel' | 'off';
// The round Ball's look: `off` is the flat palette Ball; the others are the
// code-drawn marbles (`render/marble.ts`), the strobe disc
// (`render/strobeDisc.ts`) and, in `Palette colors`, the dots' simple
// designs at the Ball's size (`render/dotMarble.ts`). `glass` exists only
// as a simple design. `granite`, `marblestone`, `pebble` and `fur` are
// recipe skins (`render/recipeSkin.ts`), in their own colours only (spec
// `Proposed: recipe skins in the Ball card's Skin`).
export type RecipeSkinChoice = 'granite' | 'marblestone' | 'pebble' | 'fur';
export const RECIPE_SKIN_CHOICES: readonly RecipeSkinChoice[] = ['granite', 'marblestone', 'pebble', 'fur'];
export type BallSkinChoice = 'off' | 'glass' | 'swirl' | 'catseye' | 'onionskin' | RecipeSkinChoice | 'strobe';
export const BALL_SKIN_CHOICES: readonly BallSkinChoice[] = [
  'off', 'glass', 'swirl', 'catseye', 'onionskin', ...RECIPE_SKIN_CHOICES, 'strobe',
];
// The dots' skins: the Ball's list (spec `Proposed: recipe skins on the
// dots, each dot its own stone`). The marbles are drawn for small sizes
// (`render/dotMarble.ts`); on the dots each recipe skin shows several
// stones of its kind (`render/dotRecipeSkin.ts`).
export type ParticleSkinChoice = BallSkinChoice;
export const PARTICLE_SKIN_CHOICES: readonly ParticleSkinChoice[] = BALL_SKIN_CHOICES;
// Where a skin's colours come from, on both cards: `tint` (`Palette
// colors`) the design in greys, tinted by the card's `Color`; `own`
// (`Own colors`) the marble's own colours.
export type ParticleSkinColor = 'tint' | 'own';
export type SkinColor = ParticleSkinColor;
export const PARTICLE_SKIN_COLORS: readonly ParticleSkinColor[] = ['tint', 'own'];

// The colour way a skin is drawn in, which is the chosen one unless the
// design has only one: `Glass` exists only in `Palette colors` (spec
// `Proposed: one skin vocabulary for the Ball and the dots`); the recipe
// skins only in their own. Null for a design whose colours can be chosen.
export function fixedSkinColor(skin: BallSkinChoice | ParticleSkinChoice): SkinColor | null {
  return skin === 'glass' ? 'tint' : isRecipeSkin(skin) ? 'own' : null;
}

export function isRecipeSkin(skin: BallSkinChoice | ParticleSkinChoice): skin is RecipeSkinChoice {
  return (RECIPE_SKIN_CHOICES as readonly string[]).includes(skin);
}

// Marbles with clear glass round their core, ribbons or eye, whose density
// `Glass` sets on the dots. `Onionskin` is nearly all panel.
export function skinHasClearGlass(skin: BallSkinChoice | ParticleSkinChoice) {
  return skin === 'glass' || skin === 'swirl' || skin === 'catseye';
}

// Skins without a white highlight, on which `Gloss` has no effect.
export function skinHasGloss(skin: BallSkinChoice | ParticleSkinChoice) {
  return skin !== 'pebble' && skin !== 'fur';
}
// The fish dots' own `Skin`: the plain fish, or koi (`koi.ts`). The marble
// skins above belong to the `Circle`.
export type FishSkin = 'off' | 'koi';
export const FISH_SKINS: readonly FishSkin[] = ['off', 'koi'];
// Drawn body shape. Physics stays circular. `fish` is a fish seen from
// above with a fixed tail; `sparkle` is the Rays X as a fixed body.
export type BodyShape = 'circle' | 'star' | 'fish' | 'sparkle';
export const BODY_SHAPES: readonly BodyShape[] = ['circle', 'star', 'fish', 'sparkle'];
// The dots' `Shape` adds `crawler`: a long soft body drawn along the head's
// path (spec `Proposed: the soft creatures in the app`). The Ball's `Shape`
// adds it too, as a look only: the Ball is the head of one big crawler (spec
// `Proposed: Crawler for the Ball's Shape`).
export type ParticleShape = BodyShape | 'crawler';
export const PARTICLE_SHAPES: readonly ParticleShape[] = [...BODY_SHAPES, 'crawler'];
export type BallShape = ParticleShape;
export const BALL_SHAPES: readonly BallShape[] = PARTICLE_SHAPES;
// Under `Crawler`: `Build` (length and width), `Skin`, the snake's
// `Pattern`. Look only.
export type CrawlerBuild = 'stout' | 'slender' | 'long' | 'thin' | 'thread';
export const CRAWLER_BUILDS: readonly CrawlerBuild[] = ['stout', 'slender', 'long', 'thin', 'thread'];
// `plain`: the body in the dot's own colour, as `Circle` is for the dots.
export type CrawlerSkin = 'plain' | 'larva' | 'parasite' | 'snake' | 'caterpillar';
export const CRAWLER_SKINS: readonly CrawlerSkin[] = ['plain', 'larva', 'parasite', 'snake', 'caterpillar'];
export type CrawlerPattern = 'plain' | 'stripes' | 'blotches';
export const CRAWLER_PATTERNS: readonly CrawlerPattern[] = ['plain', 'stripes', 'blotches'];
// `Crawl` `Wander`: the heading's wander at full size or a fifth.
export type CrawlWander = 'normal' | 'low';
export const CRAWL_WANDERS: readonly CrawlWander[] = ['normal', 'low'];
// `Crawl` `Sway`: the heading's swing from side to side (`softCrowd.ts`,
// `SWAY_ANGLE`): `gentle` half the snake's, `snake`, `deep` (`SWAY_DEEP`).
export type CrawlSway = 'off' | 'gentle' | 'snake' | 'deep';
export const CRAWL_SWAYS: readonly CrawlSway[] = ['off', 'gentle', 'snake', 'deep'];
// `Crawler` `Body wave`: the body laid across a gently curving path in a
// wave that stands on the ground: one long wave, two, two with tighter
// bends (spec `Step 2 proposed: the snake's rows`).
export type CrawlerWave = 'off' | 'one' | 'two' | 'twoDeep';
export const CRAWLER_WAVES: readonly CrawlerWave[] = ['off', 'one', 'two', 'twoDeep'];
// `Resistance`: where overlapping dots resist each other.
export type DotResistance = 'off' | 'head' | 'body';
export const DOT_RESISTANCES: readonly DotResistance[] = ['off', 'head', 'body'];
// Shape `Turn`: `off` keeps the shape upright, `motion` faces the direction
// of travel (Star, Fish, Sparkle), `spin` turns with the body's physical
// angle (every shape; the circle shows a spoke).
export type ShapeTurn = 'off' | 'motion' | 'spin';
export const SHAPE_TURNS: readonly ShapeTurn[] = ['off', 'motion', 'spin'];

// [min, max] of the shape and effect multipliers and curves, shared by the
// sliders and preset normalisation. Every multiplier's default is 1; the
// shape opacities are not multipliers (`USUAL_OPACITY`).
export const FX_RANGES = {
  curve: [-1, 1],
  particleShapeOpacity: [0, 1],
  ballShapeOpacity: [0, 1],
  trailOpacity: [0, 3],
  trailLength: [0.25, 3],
  afterglowStrength: [0, 2],
  afterglowLength: [0.25, 2],
} as const satisfies Record<string, readonly [number, number]>;

// The shape `Opacity` runs from 0 (not there) to 1 (fully opaque). At these
// values a body has its usual look (a dot's alpha is then 0.7; the Ball's
// fill about 0.4, by palette), and from there it rises to opaque. The Ball
// starts at its own; the dots start opaque, as stones must be (user, 2026-12-16); `bodyAlpha` in `motionFx.ts`.
export const USUAL_OPACITY = { particle: 0.7, ball: 0.4 } as const;

// [min, max] of the settings whose range is used in more than one place:
// the control, preset normalisation, and the renderer or audio engine that
// clamps the value again. Keep them here only: a slider wider than its preset
// range brings a saved value back clamped, with no error. A log slider may
// start above the min (it cannot reach 0); it still takes the max from here.
// `linearDamping` covers both Ball and Particles, and their `Spin damping`
// (same scale); the audio ranges cover both voices.
export const SETTING_RANGES = {
  controlBallRadius: [2, 200],
  controlBallMass: [0.1, 1000],
  linearDamping: [0, 100],
  particleCount: [0, 10000],
  particleRadius: [2, 100],
  particleSizeSpread: [0, 1],
  particleRimWidth: [5, 100],
  particleSkinGlass: [0, 1],
  particleTurnTime: [0, 3],
  particleKeel: [0, 10],
  particleWeaveTurn: [30, 600],
  particleWeaveSight: [0.2, 2],
  particleCrawl: [0, 200],
  particleMass: [0.01, 100],
  particleBrightnessResponse: [0, 100],
  particleGlowVividness: [0, 2],
  gravityStrength: [0.01, 100],
  gravityCoreRadius: [10, 400],
  tiltStrength: [0.01, 10],
  tiltDeadZone: [0, 10],
  audioFrequencyHz: [30, 10000],
  audioFrequencySpread: [1, 2],
  // `Sound Len.` before 2026-12-11: start to silence, attack included. Kept
  // to read older presets, which `presets.ts` turns into `Release`.
  audioDurationMs: [1, 1000],
  // `Release` of each impact voice, ms: the fall from the peak to silence
  // (spec `Proposed: an Attack for the impact sounds`).
  audioReleaseMs: [1, 1000],
  // `Attack` of each impact voice, ms: the same scale as the spin sound's
  // (`audio/spinRetrigger.ts`, spec `Proposed: an Attack for the impact sounds`).
  audioAttackMs: [1, 200],
  ballWeaveAgility: [0, 100],
  ballWeaveSight: [0, 100],
  ballSwerveStrength: [0, 100],
  // `Spin drive`: the motor's free speed, rad/s; negative is anticlockwise.
  // 1000 rpm each side (100 pi / 3 rad/s; 720 rpm earlier on 2026-12-05,
  // 40 rad/s, 382 rpm, before).
  ballSpinDrive: [-(100 * Math.PI) / 3, (100 * Math.PI) / 3],
  // `Torque`: the motor's strength, times the motor before the control.
  ballSpinTorque: [0.1, 10],
  wallFriction: [0, 1],
  // The spin sound's tone (spec `Proposed: the spin sound in the main app`):
  // `Marks` per turn, oscillator 2's pitch / oscillator 1's, and its loudness
  // / oscillator 1's.
  audioSpinMarks: [1, 720],
  audioSpinRatio: [0.25, 4],
  audioSpinMix: [0, 1],
  // `Retrigger` (spec `Proposed: retrigger the spin sound`): `Pegs`, plucks
  // per turn; `Attack` and `Release` of each pluck, ms (`audio/spinRetrigger.ts`).
  audioSpinPegs: [1, 60],
  audioSpinAttackMs: [1, 200],
  audioSpinReleaseMs: [10, 2000],
  // `Volume` of each voice, as a gain factor: 0 (`Off`) or -20 dB to +12 dB
  // (`sim/voiceVolume.ts`).
  audioVolume: [0, 10 ** (12 / 20)],
} as const satisfies Record<string, readonly [number, number]>;

// The Particles card `Count` choices. The last one is the preset maximum.
export const PARTICLE_COUNT_CHOICES = [0, 1, 3, 10, 30, 100, 200, 500, 1000, 2000, 5000, 10000] as const;

export type AudioWaveform = 'sine' | 'triangle' | 'sawtooth' | 'square';

// The Audio card's `Spin sound`: off, a named number of marks per turn, or
// `custom` (a `Marks` value off the named ones). See `audio/spinSound.ts`.
export type AudioSpinSound = 'off' | 'hum' | 'whirr' | 'whistle' | 'custom';

export type DotpingSettings = {
  collisionMode: CollisionMode;
  particlePalette: ParticlePalette;
  dotCombiMode: DotCombiMode;
  gravityMode: GravityMode;
  gravityStrength: number;
  // `Gravity core` (Mode card, 2026-12-02): the Ball pulls as a uniform
  // sphere, the Gravity core: one formula inside and outside, the exact
  // inverse square outside, no fade and no cap, given as a velocity change
  // for every dot. Off: the fade, as before. See `gravityCore.ts`.
  gravityCore: boolean;
  // `Core radius`, px: the core is this or the Ball's radius, whichever is
  // larger. Kept while `Gravity core` is off.
  gravityCoreRadius: number;
  // `Gravity reaction` (Mode card, 2026-12-01): each dot pulls a released
  // Ball back as hard as the Ball's Gravity or Anti-gravity pulls the dot
  // (Newton's third law), so a dot resting on the Ball no longer pushes it
  // away. Off: Gravity is one-way, as before. A held Ball is not affected.
  gravityReaction: boolean;
  // `Tilt` and `Tilt strength` (Mode card, 2026-12-11): the table tilted,
  // the same downhill pull on every dot and the released Ball, whatever
  // their mass. `1.00G` is the table stood upright (`tilt.ts`).
  tiltMode: TiltMode;
  tiltStrength: number;
  // `Dead zone` (Mode card, 2026-12-13), degrees: in `Device`, a device
  // tilted less than this counts as level; the pull grows from 0 at its
  // edge, without a jump (`tilt.ts`, `deadZoneShare`).
  tiltDeadZone: number;
  particleCount: number;
  particleRadius: number;
  // `Size spread` (2026-12-11): 0 every dot `Size`, 1 half to double
  // `Size` (`sizeSpread.ts`). Masses follow the sizes, one density.
  particleSizeSpread: number;
  particleMass: number;
  particleLeaderVisible: boolean;
  particleRimWidth: number;
  particleBrightnessResponse: number;
  particleGlowMode: ParticleGlowMode;
  particleGlowVividness: number;
  contactRestitution: number;
  particleFriction: number;
  particleLinearDamping: number;
  // Rapier angular damping: how long a dot keeps its spin. 0 keeps it until a
  // contact changes it.
  particleSpinDamping: number;
  controlBallPalette: BallPalette;
  controlBallRimEnabled: boolean;
  // Shapes and motion effects, stored in presets. One shape per card; the
  // effects are drawn over it.
  particleShape: ParticleShape;
  // Under `Shape` `Crawler` (look only), in presets.
  particleCrawlerBuild: CrawlerBuild;
  particleCrawlerSkin: CrawlerSkin;
  particleCrawlerPattern: CrawlerPattern;
  // `Squirm`: whether the body's wave of shortening shows.
  particleCrawlerSquirm: boolean;
  // `Body wave`: the body's standing wave (not on `Stout`). In presets.
  particleCrawlerWave: CrawlerWave;
  // `Crawl` (px/s): each dot's own speed along its own heading; a knock
  // fades back in about 0.5 s (`sim/softCrowd.ts`). 0: none. With it,
  // `Wander` and `Sharp turns`. Up to `SOFT_MAX_COUNT` dots. In presets.
  particleCrawl: number;
  particleCrawlWander: CrawlWander;
  particleCrawlTurns: boolean;
  // `Sway` (not while `Body wave` acts) and `Pulse` (the push in beats,
  // once per squirm wave). In presets.
  particleCrawlSway: CrawlSway;
  particleCrawlPulse: boolean;
  // `Resistance`: overlapping dots resist each other (3 /s at full overlap)
  // at the head or along the whole drawn body; `Independent overlap` only.
  // In presets.
  particleResistance: DotResistance;
  ballShape: BallShape;
  // Under the Ball's `Shape` `Crawler` (look only), as the dots' keys. In
  // presets.
  ballCrawlerBuild: CrawlerBuild;
  ballCrawlerSkin: CrawlerSkin;
  ballCrawlerPattern: CrawlerPattern;
  ballCrawlerSquirm: boolean;
  ballCrawlerWave: CrawlerWave;
  // See ShapeTurn. Older presets stored a boolean (true = motion).
  particleShapeTurn: ShapeTurn;
  // `Turn time`: about how many seconds a half turn takes a dot's shape with
  // `Turn` `Motion` (`sim/facing.ts`). 0: at once. A look only. In presets.
  particleTurnTime: number;
  // `Keel` (1/s): how fast a dot's path bends toward where it faces
  // (`keelVelocity`). 0: not at all. Needs a `Turn time`. In presets.
  particleKeel: number;
  // `Weave` for the dots (`sim/dotWeave.ts`): they avoid each other and the
  // walls; `Agility`, the sharpest turn (degrees a second); `Sight`, how far
  // ahead they look (s). Acts up to `DOT_WEAVE_MAX_COUNT` dots. In presets.
  particleWeave: boolean;
  particleWeaveTurn: number;
  particleWeaveSight: number;
  ballShapeTurn: ShapeTurn;
  // Sparkle spike curvature, -1 to 1, like the Rays curve.
  particleShapeCurve: number;
  ballShapeCurve: number;
  // Multiplier on the body's own alphas; 1 is the original look.
  particleShapeOpacity: number;
  ballShapeOpacity: number;
  particleFxRays: boolean;
  particleFxRaysTurn: boolean;
  // Rays spike curvature, -1 to 1: 1 convex (brush tip), 0 straight, -1 concave.
  particleFxRaysCurve: number;
  particleFxTrail: boolean;
  // Tail / Trail opacity and length multipliers; 1 is the original look.
  particleFxTrailOpacity: number;
  particleFxTrailLength: number;
  particleFxAfterglow: boolean;
  // Afterglow strength (opacity) and length (time stretch) multipliers.
  particleFxAfterglowStrength: number;
  particleFxAfterglowLength: number;
  ballFxRays: boolean;
  ballFxRaysTurn: boolean;
  ballFxRaysCurve: number;
  ballFxTrail: boolean;
  ballFxTrailOpacity: number;
  ballFxTrailLength: number;
  ballFxAfterglow: boolean;
  ballFxAfterglowStrength: number;
  ballFxAfterglowLength: number;
  controlBallMode: ControlBallMode;
  controlBallRadius: number;
  controlBallMass: number;
  controlBallFriction: number;
  controlBallLinearDamping: number;
  // The released ball steers around nearby particles. See `ballWeave.ts`.
  ballWeave: boolean;
  // 0 to 100. How fast the ball can go and still avoid particles.
  ballWeaveAgility: number;
  // 0 to 100. How early the ball starts to turn.
  ballWeaveSight: number;
  // The ball also turns just before walls.
  ballWeaveWalls: boolean;
  // Rapier angular damping of the Ball: how long it keeps its spin.
  ballSpinDamping: number;
  // `Spin by hand`: a second finger turns the held Ball, the spin stays, the
  // first finger throws (`Spin & Flick` with `Grip`). The other ways live in
  // `Spin Lab`. See `ballHand.ts`.
  ballSpinByHand: boolean;
  // `Motor`: the `Spin drive` motor is connected to the Ball. Off, it is no
  // load at all, whatever the slider says. See `spinTurn.ts`.
  ballSpinMotor: boolean;
  // `Spin drive`: a toy motor's free speed in rad/s (clockwise positive); at
  // 0 a connected motor is shorted and brakes. Its torque falls from the
  // most at rest to 0 at this speed. See `spinTurn.ts`.
  ballSpinDrive: number;
  // `Torque`: the motor's strength (its stall torque), 1 = the motor before
  // the control. Only the spin-up, the brake at 0 and how hard a load slows
  // it change. See `spinTurn.ts`.
  ballSpinTorque: number;
  // A spinning released Ball curves to the side it spins toward. See
  // `ballSwerve.ts`.
  ballSwerve: boolean;
  // 0 to 100. How hard a spinning Ball curves.
  ballSwerveStrength: number;
  controlBallMaxSpeed: number;
  pointerVelocityScale: number;
  wallRestitution: number;
  // How much the walls grip a body (0 to 1), times the body's own Friction.
  // 0: walls do not grip, as before 2026-11-29. See `wallFriction.ts`.
  wallFriction: number;
  // Rapier `World.lengthUnit` (`?lu=`); see DEFAULT_RAPIER_LENGTH_UNIT.
  rapierLengthUnit: number;
  // Which engine moves `Independent overlap` particles: `js` (the TS
  // engine, default) or `rapier` (`?ov=rapier`, kept for comparison until
  // the Rapier overlap path is removed). Not part of presets. See
  // `overlapParticles.ts`.
  overlapEngine: OverlapEngine;
  // TS overlap engine only (`?bc=surface` brings back the earlier contact
  // for comparison). Not part of presets. See
  // `overlapParticles.ts` and `ballImpacts.ts`.
  overlapBallContact: OverlapBallContact;
  // Entry into `Physical collision` (`?entry=held` brings back the first
  // version for comparison). Not part of presets. See `physicalEntry.ts`.
  physicalEntryMode: PhysicalEntryMode;
  // Target frame rate in `Physical collision` (`?physfps=`, a goal): sets
  // the physics time limit above which covered dots rest. Not part of
  // presets. See `physicalEntry.ts`.
  physicalTargetFps: number;
  // `on` (default): a held Ball pressed on a wall is gripped by `Wall
  // friction` as hard as the finger presses (`wallPressSpin` in
  // `wallFriction.ts`); the finger presses with the same force whatever the
  // Weight (2026-12-05). `accel` (`?wallpress=accel`) brings back the press
  // of 2026-12-04, the same acceleration for every Weight; `off`
  // (`?wallpress=off`) the behaviour before 2026-12-04: no grip without a
  // bounce. Both for comparison. Not part of presets.
  wallPress: WallPress;
  // A factor on how hard the finger presses (`PRESS_FULL_ACCEL`), 1 = the
  // constant. Set only by `Spin Lab`'s `Press strength`, to find the value
  // the constant should have; the main app keeps 1. Not part of presets.
  wallPressStrength: number;
  // `?rays=quad` brings back the square ray sprites for comparison. Not
  // part of presets.
  rayDrawing: RayDrawing;
  // The Ball card's `Skin` (`off` reads `Plain`), also `?skin=`: the round
  // Ball drawn as a glass marble or a strobe disc whose pattern turns with
  // the Ball (spec `Proposed: the look of the Ball and dots: marble`). In
  // presets since 2026-12-05 (spec `Proposed: tidy the Ball card, and a Skin
  // choice`); `?skin=` wins at startup.
  ballSkin: BallSkinChoice;
  // Its colours (also `?skincolor=`): `own` (`Own colors`, default:
  // today's detailed marble) or `tint` (`Palette colors`: the dots' simple
  // design at the Ball's size, tinted by the Ball's `Color`). In presets
  // since 2026-12-06; older presets load `own`.
  ballSkinColor: SkinColor;
  // `Gloss` (also `?gloss=`): `off` leaves out the white highlights. In
  // presets since 2026-12-06.
  ballSkinGloss: 'on' | 'off';
  // `on`: a marble's pattern is blurred along its turn as it spins, so its
  // colours blend into rings; `off` (`?spinblur=off`) keeps it sharp. The
  // strobe disc is always sharp. Not part of presets.
  ballSkinSpinBlur: 'on' | 'off';
  // The Particles card's `Skin` (`off` reads `Plain`), also `?pskin=`:
  // round dots drawn as small marbles whose pattern turns with each dot,
  // under a light that does not turn. In presets since 2026-12-06 (spec
  // `Proposed: the dots' skin on the Particles card`); the URL wins at
  // startup.
  particleSkin: ParticleSkinChoice;
  // `Skin color` (also `?pskincolor=`): `tint` (`Palette`, way A) draws the
  // marble in greys, coloured by the dot's palette colour; `own` (`Marble`,
  // way B) uses the marble's own colours. In presets.
  particleSkinColor: ParticleSkinColor;
  // `Gloss` (also `?pgloss=`): `off` draws the marble dots without their
  // white highlight and rim arc (the rim shade stays). In presets.
  particleSkinGloss: 'on' | 'off';
  // `Glass`: the density of a marble's glass alone, 0 clear to 1 opaque; the
  // core, ribbons or eye and the highlight keep theirs (`skinHasClearGlass`).
  particleSkinGlass: number;
  // The Particles card's `Skin` while `Shape` is `Fish`, and the coats ticked
  // under `Koi`, as `koi.ts` stores them. In presets.
  particleFishSkin: FishSkin;
  particleKoi: string;
  // The Ball card's `Skin` while `Shape` is `Fish`, and its one coat (spec
  // `Proposed: Koi for the Ball's Fish`). In presets.
  ballFishSkin: FishSkin;
  ballKoi: KoiCoat;
  // Canvas multisampling (4x MSAA). Off by default since 2026-11-27: on an
  // iPad it cost more than any effect, and sprites have their own soft
  // edges; only vector shapes (the Ball, its trail, the table frame) lose
  // a little smoothness (user: slight, acceptable). `?aa=on` brings it back.
  // Not part of presets.
  canvasAntialias: boolean;
  soundEnabled: boolean;
  audioBallWaveform: AudioWaveform;
  audioBallFrequencyHz: number;
  audioBallFrequencySpread: number;
  // `Attack` (2026-12-11): the rise from silence of each impact, ms, per
  // voice. Old presets load 1 ms, the attack before the control.
  audioBallAttackMs: number;
  // `Release` (2026-12-11, was `Sound Len.`): the fall from the peak to
  // silence, ms. The voice lasts `Attack` + `Release`.
  audioBallReleaseMs: number;
  audioParticleWaveform: AudioWaveform;
  audioParticleFrequencyHz: number;
  audioParticleFrequencySpread: number;
  audioParticleAttackMs: number;
  audioParticleReleaseMs: number;
  // The Ball's spin sound (Audio card, `Spin` tab): a continuous voice whose
  // pitch is `audioSpinMarks` x turns per second. Stored in presets; on
  // (`Hum`) by default since 2026-12-05.
  audioSpinSound: AudioSpinSound;
  audioSpinMarks: number;
  audioSpinWave1: AudioWaveform;
  audioSpinWave2: AudioWaveform;
  audioSpinRatio: number;
  audioSpinMix: number;
  // `Retrigger` (2026-12-08): the spin voice plucked `audioSpinPegs` times
  // per turn, each pluck rising in `audioSpinAttackMs` and dying away in
  // `audioSpinReleaseMs`. Off by default and in every older preset.
  audioSpinRetrigger: boolean;
  audioSpinPegs: number;
  audioSpinAttackMs: number;
  audioSpinReleaseMs: number;
  // `Volume` of each voice (the last row of each Audio tab): a gain factor on
  // that voice alone, 1 = 0 dB = the loudness before the control, 0 = `Off`.
  // Stored in presets; old presets load 1.
  audioBallVolume: number;
  audioParticleVolume: number;
  audioSpinVolume: number;
  debug: boolean;
};

// Rapier scales its length tolerances by `lengthUnit`, including the cap on
// the speed at which it pushes overlapping bodies apart (about 10 units per
// second per unit). At 1 in this 1 unit = 1 px world, dots pressed together
// by Gravity sank into each other; 10 keeps them apart (2026-11-28, user's
// check; `?lu=1` shows the old behaviour). See
// docs/tech/rapier-length-unit-in-a-pixel-world.md.
export const DEFAULT_RAPIER_LENGTH_UNIT = 10;

export const DEFAULT_SETTINGS: DotpingSettings = {
  collisionMode: 'collision-physical',
  particlePalette: 'blue',
  dotCombiMode: 'off',
  gravityMode: 'none',
  gravityStrength: 1,
  gravityCore: false,
  gravityCoreRadius: GRAVITY_CORE_RADIUS_DEFAULT,
  gravityReaction: false,
  tiltMode: 'off',
  tiltStrength: 0.1,
  tiltDeadZone: 3,
  particleCount: 500,
  particleRadius: 8,
  particleSizeSpread: 0,
  particleMass: 0.15,
  particleLeaderVisible: false,
  particleRimWidth: 100,
  particleBrightnessResponse: 10,
  particleGlowMode: 'gold',
  particleGlowVividness: 0.85,
  contactRestitution: 0.3,
  particleFriction: 0.02,
  particleLinearDamping: 0.01,
  particleSpinDamping: 0,
  controlBallPalette: 'blue',
  controlBallRimEnabled: true,
  particleShape: 'circle',
  particleCrawlerBuild: 'slender',
  particleCrawlerSkin: 'larva',
  particleCrawlerPattern: 'plain',
  particleCrawlerSquirm: true,
  particleCrawlerWave: 'off',
  particleCrawl: 0,
  particleCrawlWander: 'normal',
  particleCrawlTurns: true,
  particleCrawlSway: 'off',
  particleCrawlPulse: false,
  particleResistance: 'off',
  ballShape: 'circle',
  ballCrawlerBuild: 'slender',
  ballCrawlerSkin: 'larva',
  ballCrawlerPattern: 'plain',
  ballCrawlerSquirm: true,
  ballCrawlerWave: 'off',
  particleShapeTurn: 'motion',
  particleTurnTime: 0,
  particleKeel: 0,
  particleWeave: false,
  particleWeaveTurn: 300,
  particleWeaveSight: 1,
  ballShapeTurn: 'motion',
  particleShapeCurve: -0.75,
  ballShapeCurve: -0.75,
  particleShapeOpacity: 1,
  ballShapeOpacity: USUAL_OPACITY.ball,
  particleFxRays: false,
  particleFxRaysTurn: false,
  particleFxRaysCurve: -0.75,
  particleFxTrail: false,
  particleFxTrailOpacity: 1,
  particleFxTrailLength: 1,
  particleFxAfterglow: false,
  particleFxAfterglowStrength: 1,
  particleFxAfterglowLength: 1,
  ballFxRays: false,
  ballFxRaysTurn: false,
  ballFxRaysCurve: -0.75,
  ballFxTrail: false,
  ballFxTrailOpacity: 1,
  ballFxTrailLength: 1,
  ballFxAfterglow: false,
  ballFxAfterglowStrength: 1,
  ballFxAfterglowLength: 1,
  controlBallMode: 'persistent',
  controlBallRadius: 52,
  controlBallMass: 100,
  controlBallFriction: 0.02,
  controlBallLinearDamping: 0.04,
  ballWeave: false,
  ballWeaveAgility: 50,
  ballWeaveSight: 50,
  ballWeaveWalls: true,
  ballSpinDamping: 0,
  ballSpinByHand: false,
  ballSpinMotor: false,
  ballSpinDrive: 0,
  ballSpinTorque: 1,
  ballSwerve: false,
  ballSwerveStrength: 50,
  controlBallMaxSpeed: 5200,
  pointerVelocityScale: 1,
  wallRestitution: 0.3,
  wallFriction: 0,
  rapierLengthUnit: DEFAULT_RAPIER_LENGTH_UNIT,
  overlapEngine: 'js',
  overlapBallContact: 'impact',
  physicalEntryMode: 'rest',
  physicalTargetFps: 60,
  wallPress: 'on',
  wallPressStrength: 1,
  rayDrawing: 'mesh',
  ballSkin: 'off',
  ballSkinColor: 'own',
  ballSkinGloss: 'on',
  ballSkinSpinBlur: 'on',
  particleSkin: 'off',
  particleSkinColor: 'tint',
  particleSkinGloss: 'on',
  particleSkinGlass: 0.3,
  particleFishSkin: 'off',
  particleKoi: DEFAULT_KOI,
  ballFishSkin: 'off',
  ballKoi: DEFAULT_BALL_KOI,
  canvasAntialias: false,
  soundEnabled: true,
  audioBallWaveform: 'triangle',
  audioBallFrequencyHz: 4000,
  audioBallFrequencySpread: 1,
  audioBallAttackMs: 1,
  // 149 = the former `Sound Len.` 150 ms less its 1 ms attack: as before.
  audioBallReleaseMs: 149,
  audioParticleWaveform: 'sine',
  audioParticleFrequencyHz: 4000,
  audioParticleFrequencySpread: 1,
  audioParticleAttackMs: 1,
  audioParticleReleaseMs: 149,
  // On, as a soft hum: `Hum` (60 marks per turn), Sine + Sine (specs
  // `Proposed: new defaults for the spin sound` and `Proposed: the spin
  // sound on by default, and tidier motor rows`; before 2026-12-05, off
  // with Whirr, Sawtooth + Square, which `Spin Lab` keeps). A Ball at rest
  // is silent.
  audioSpinSound: 'hum',
  audioSpinMarks: 60,
  audioSpinWave1: 'sine',
  audioSpinWave2: 'sine',
  audioSpinRatio: 1.25,
  audioSpinMix: 0.5,
  audioSpinRetrigger: false,
  audioSpinPegs: 4,
  audioSpinAttackMs: 5,
  audioSpinReleaseMs: 300,
  audioBallVolume: 1,
  audioParticleVolume: 1,
  // +6 dB (user, 2026-12-05): the spin sound's base level is kept, so its
  // default sits above 0 dB.
  audioSpinVolume: volumeFromDb(6),
  debug: false,
};
