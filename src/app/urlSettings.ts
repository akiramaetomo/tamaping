import {
  BALL_SKIN_CHOICES,
  PARTICLE_SKIN_CHOICES,
  type BallSkinChoice,
  type DotpingSettings,
  type ParticleSkinChoice,
  type ParticleSkinColor,
  type WallPress,
} from '../sim/settings';
import { debugVisibleFromParams } from './debugPanel';

// Hidden overrides read from the page URL, such as `?lu=10`, `?ov=rapier`,
// `?bc=surface`, `?entry=held`, `?physfps=30`, `?rays=quad`, `?aa=on`,
// `?fx=trail`, `?wallpress=off`, `?skin=swirl`, `?spinblur=off`,
// `?pskin=swirl`, `?pskincolor=own`, `?pgloss=off` and `?debug=1`. Invalid values keep the
// defaults. Every switch is listed in docs/url-switches.md; keep that list in
// step.
// The spin trial scene (`?fx=swerve`); `Spin Lab` starts from it too.
export const SPIN_SCENE_SETTINGS = {
  ballSpinByHand: true,
  ballSwerve: true,
  ballSpinDamping: 0.5,
  ballShape: 'circle',
  ballShapeTurn: 'spin',
  controlBallRadius: 60,
  controlBallFriction: 0.5,
  controlBallLinearDamping: 0.3,
  particleShape: 'circle',
  particleShapeTurn: 'spin',
  particleCount: 200,
  particleRadius: 12,
  particleMass: 1,
  particleFriction: 0.5,
  particleLinearDamping: 1,
  particleSpinDamping: 1,
  collisionMode: 'collision-physical',
  gravityMode: 'none',
  contactRestitution: 0.5,
  wallRestitution: 0.6,
} as const satisfies Partial<DotpingSettings>;

// The dots' marble scene (`?fx=marbles`).
export const MARBLE_SCENE_SETTINGS = {
  particleShape: 'circle',
  particleCount: 60,
  particleRadius: 20,
  collisionMode: 'collision-physical',
  gravityMode: 'none',
} as const satisfies Partial<DotpingSettings>;

// `?fx=school`: a school of koi that avoid each other, for judging the dots'
// `Weave`. No Ball until the screen is touched, and bounces without loss, so
// the fish keep swimming.
const SCHOOL_SCENE_SETTINGS = {
  controlBallMode: 'touch',
  particleShape: 'fish',
  particleShapeTurn: 'motion',
  particleTurnTime: 0,
  particleFishSkin: 'koi',
  particleCount: 30,
  particleRadius: 8,
  particleLinearDamping: 0,
  particleWeave: true,
  collisionMode: 'collision-physical',
  gravityMode: 'none',
  contactRestitution: 1,
  wallRestitution: 1,
} as const satisfies Partial<DotpingSettings>;
// `?fx=ballkoi`: a large Ball as a koi among the default crowd, for judging
// the Ball's `Koi` up close (spec `Proposed: Koi for the Ball's Fish`). The
// coat is chosen on the Ball card.
const BALL_KOI_SCENE_SETTINGS = {
  ballShape: 'fish',
  ballShapeTurn: 'motion',
  ballFishSkin: 'koi',
  controlBallRadius: 40,
} as const satisfies Partial<DotpingSettings>;
// `?fx=ballcrawler`: the Ball as a slender larva among the default crowd,
// small enough that its body fits a phone screen (spec `Proposed: Crawler
// for the Ball's Shape`). Build and skin are chosen on the Ball card.
const BALL_CRAWLER_SCENE_SETTINGS = {
  ballShape: 'crawler',
  ballCrawlerBuild: 'slender',
  ballCrawlerSkin: 'larva',
  controlBallRadius: 30,
} as const satisfies Partial<DotpingSettings>;
// `?fx=crawler`: a crowd of larvae that crawl and lie on each other, for
// judging `Shape` `Crawler`, `Crawl` and `Resistance` (spec `Proposed: the
// soft creatures in the app`). No Ball until the screen is touched; dots
// overlap, so they can ride over each other.
export const CRAWLER_SCENE_SETTINGS = {
  controlBallMode: 'touch',
  particleShape: 'crawler',
  particleCrawlerBuild: 'slender',
  particleCrawlerSkin: 'larva',
  particleCount: 30,
  particleRadius: 10,
  particleSizeSpread: 0,
  particleLinearDamping: 0,
  particleCrawl: 20,
  particleCrawlWander: 'normal',
  particleCrawlTurns: true,
  particleResistance: 'head',
  particleWeave: false,
  collisionMode: 'independence-overlapping',
  gravityMode: 'none',
  tiltMode: 'off',
} as const satisfies Partial<DotpingSettings>;
// `?fx=snake`: a few thin snakes whose bodies lie in a wave on the ground,
// for judging `Body wave` (spec `Step 2 proposed: the snake's rows`). As
// `?fx=crawler` otherwise; `Damping` 0 so they keep the full 150 px/s.
export const SNAKE_SCENE_SETTINGS = {
  ...CRAWLER_SCENE_SETTINGS,
  particleCrawlerBuild: 'thin',
  particleCrawlerSkin: 'snake',
  particleCrawlerPattern: 'blotches',
  particleCrawlerWave: 'one',
  particleCount: 10,
  particleCrawl: 150,
} as const satisfies Partial<DotpingSettings>;
// px/s at the start, an easy swim; the default start is slower.
const SCHOOL_SPEED = 70;

export function startSpeedFromUrl(search: string): number | null {
  return (new URLSearchParams(search).get('fx') ?? '').split(',').includes('school') ? SCHOOL_SPEED : null;
}

export function settingsFromUrl(defaults: DotpingSettings, search: string): DotpingSettings {
  const params = new URLSearchParams(search);
  const settings = { ...defaults };
  const lengthUnit = Number(params.get('rapierLengthUnit') ?? params.get('lu'));

  if (Number.isFinite(lengthUnit) && lengthUnit > 0) {
    settings.rapierLengthUnit = Math.min(lengthUnit, 1000);
  }

  const overlapEngine = params.get('overlapEngine') ?? params.get('ov');
  if (overlapEngine === 'rapier' || overlapEngine === 'js') {
    settings.overlapEngine = overlapEngine;
  }

  const ballContact = params.get('overlapBallContact') ?? params.get('bc');
  if (ballContact === 'surface' || ballContact === 'impact') {
    settings.overlapBallContact = ballContact;
  }

  const physicalEntryMode = params.get('physicalEntryMode') ?? params.get('entry');
  if (physicalEntryMode === 'rest' || physicalEntryMode === 'held') {
    settings.physicalEntryMode = physicalEntryMode;
  }

  // `?wallpress=off`: a held Ball pressed on a wall is not gripped (the
  // behaviour before 2026-12-04, for comparison).
  const wallPress = wallPressFromUrl(params);
  if (wallPress) {
    settings.wallPress = wallPress;
  }

  // The skins of the Ball and the dots: `?skin=`, `?skincolor=`, `?gloss=`
  // (the Ball card), `?pskin=`, `?pskincolor=`, `?pgloss=` (the Particles
  // card); `?spinblur=off` keeps a marble sharp.
  Object.assign(settings, skinFromUrlParams(params));
  const spinBlur = spinBlurFromUrl(params);
  if (spinBlur) {
    settings.ballSkinSpinBlur = spinBlur;
  }

  const physicalTargetFps = Number(params.get('physicalTargetFps') ?? params.get('physfps'));
  if (Number.isFinite(physicalTargetFps) && physicalTargetFps >= 1 && physicalTargetFps <= 240) {
    settings.physicalTargetFps = physicalTargetFps;
  }

  const antialias = params.get('canvasAntialias') ?? params.get('aa');
  if (antialias === 'on' || antialias === 'off') {
    settings.canvasAntialias = antialias === 'on';
  }

  const rayDrawing = params.get('rayDrawing') ?? params.get('rays');
  if (rayDrawing === 'mesh' || rayDrawing === 'quad') {
    settings.rayDrawing = rayDrawing;
  }

  // `?fx=rays,trail,afterglow` turns the motion effects on for dots and ball;
  // `star`, `fish` or `sparkle` sets both shapes, and `shapeturn` turns
  // them to the direction of motion.
  const fx = (params.get('fx') ?? '').split(',');
  if (fx.includes('rays')) {
    settings.particleFxRays = true;
    settings.ballFxRays = true;
  }
  if (fx.includes('trail')) {
    settings.particleFxTrail = true;
    settings.ballFxTrail = true;
  }
  if (fx.includes('afterglow')) {
    settings.particleFxAfterglow = true;
    settings.ballFxAfterglow = true;
  }
  for (const shape of ['star', 'fish', 'sparkle'] as const) {
    if (fx.includes(shape)) {
      settings.particleShape = shape;
      settings.ballShape = shape;
    }
  }
  if (fx.includes('shapeturn')) {
    settings.particleShapeTurn = 'motion';
    settings.ballShapeTurn = 'motion';
  }
  // `spin`: both cards turn with the body's physical angle.
  if (fx.includes('spin')) {
    settings.particleShapeTurn = 'spin';
    settings.ballShapeTurn = 'spin';
  }
  // `weave` opens the trial scene for judging `Weave` by hand. Particles barely
  // move, and the gaps between them are wider than the ball.
  if (fx.includes('weave')) {
    Object.assign(settings, {
      ballWeave: true,
      ballShape: 'fish',
      ballShapeTurn: 'motion',
      controlBallRadius: 12,
      controlBallMass: 0.1,
      controlBallLinearDamping: 0,
      particleCount: 100,
      particleRadius: 4,
      particleMass: 100,
      particleLinearDamping: 100,
      collisionMode: 'collision-physical',
      gravityMode: 'antigravity',
      gravityStrength: 0.5,
      contactRestitution: 0.8,
      wallRestitution: 0.8,
    } satisfies Partial<DotpingSettings>);
  }

  // `swerve` (or `flick`) opens the trial scene for spinning the Ball and
  // `Swerve`: a large Ball that shows its spin, turned by a second finger
  // (`Spin by hand`), among a loose crowd of dots that take spin from it
  // (Friction raised) and show theirs. The other ways are in `Spin Lab`.
  // `crowd` changes nothing: like every `?fx=` page it opens the default
  // crowd without restoring the working state, so a ready-made check starts
  // from the same scene (for example `?fx=crowd&pskin=swirl`).
  // `marbles`: a few large dots that roll when the Ball pushes them, for
  // looking at the dots' marbles (`?pskin=`) up close.
  if (fx.includes('marbles')) {
    Object.assign(settings, MARBLE_SCENE_SETTINGS);
  }

  if (fx.includes('school')) {
    Object.assign(settings, SCHOOL_SCENE_SETTINGS);
  }

  if (fx.includes('ballkoi')) {
    Object.assign(settings, BALL_KOI_SCENE_SETTINGS);
  }

  if (fx.includes('ballcrawler')) {
    Object.assign(settings, BALL_CRAWLER_SCENE_SETTINGS);
  }

  if (fx.includes('crawler')) {
    Object.assign(settings, CRAWLER_SCENE_SETTINGS);
  }

  if (fx.includes('snake')) {
    Object.assign(settings, SNAKE_SCENE_SETTINGS);
  }

  if (fx.includes('swerve') || fx.includes('flick')) {
    Object.assign(settings, SPIN_SCENE_SETTINGS);
  }

  if (debugVisibleFromParams(params)) {
    settings.debug = true;
  }

  return settings;
}

// `?wallpress=on|accel|off` (`wallPress`); also read by `Spin Lab`. Null when
// absent or unknown.
export function wallPressFromUrl(params: URLSearchParams): WallPress | null {
  const value = (params.get('wallPress') ?? params.get('wallpress'))?.trim().toLowerCase();
  return value === 'on' || value === 'accel' || value === 'off' ? value : null;
}

// `?skin=glass|swirl|catseye|onionskin|granite|marblestone|pebble|fur|strobe|off` (`ballSkin`); also read by
// `Spin Lab`. Null when absent or unknown.
export function ballSkinFromUrl(params: URLSearchParams): BallSkinChoice | null {
  const value = params.get('skin')?.trim().toLowerCase();
  return BALL_SKIN_CHOICES.includes(value as BallSkinChoice) ? (value as BallSkinChoice) : null;
}

// `?spinblur=on|off` (`ballSkinSpinBlur`); also read by `Spin Lab`.
export function spinBlurFromUrl(params: URLSearchParams): 'on' | 'off' | null {
  const value = params.get('spinblur')?.trim().toLowerCase();
  return value === 'on' || value === 'off' ? value : null;
}

// The skin values the URL sets, for the Ball (`?skin=`, `?skincolor=`,
// `?gloss=`) and the dots (`?pskin=`, `?pskincolor=`, `?pgloss=`), to lay
// over a restored work or a bench: the URL wins at startup.
type SkinSettings = Pick<DotpingSettings,
  'ballSkin' | 'ballSkinColor' | 'ballSkinGloss' | 'particleSkin' | 'particleSkinColor' | 'particleSkinGloss'>;
export function skinFromUrlParams(params: URLSearchParams): Partial<SkinSettings> {
  const values: Partial<SkinSettings> = {
    ballSkin: ballSkinFromUrl(params) ?? undefined,
    ballSkinColor: skinColorFromUrl(params, 'skincolor') ?? undefined,
    ballSkinGloss: onOffFromUrl(params, 'gloss') ?? undefined,
    particleSkin: particleSkinFromUrl(params) ?? undefined,
    particleSkinColor: skinColorFromUrl(params, 'pskincolor') ?? undefined,
    particleSkinGloss: onOffFromUrl(params, 'pgloss') ?? undefined,
  };
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

// `?pskin=glass|swirl|catseye|onionskin|granite|marblestone|pebble|fur|strobe|off`
// (`particleSkin`). Null when absent or unknown.
export function particleSkinFromUrl(params: URLSearchParams): ParticleSkinChoice | null {
  const value = params.get('pskin')?.trim().toLowerCase();
  return PARTICLE_SKIN_CHOICES.includes(value as ParticleSkinChoice) ? (value as ParticleSkinChoice) : null;
}

// `?pseed=<whole number from 1>`: one fixed draw of which dot shows which
// stone of a recipe skin, for checks and screenshots. Not a setting, not
// in presets. Null when absent or not such a number.
export function particleSkinSeedFromUrl(params: URLSearchParams): number | null {
  const value = params.get('pseed')?.trim();
  if (!value || !/^[0-9]+$/.test(value)) {
    return null;
  }
  const seed = Number(value);
  return seed >= 1 && seed <= 0xffffffff ? seed : null;
}

// `?gloss=on|off`, `?pgloss=on|off`. Null when absent or unknown.
function onOffFromUrl(params: URLSearchParams, key: string): 'on' | 'off' | null {
  const value = params.get(key)?.trim().toLowerCase();
  return value === 'on' || value === 'off' ? value : null;
}

// `?skincolor=`, `?pskincolor=`: `palette` or `marble`, as the menu says;
// `tint` and `own`, the first names, still work. Null when absent or unknown.
function skinColorFromUrl(params: URLSearchParams, key: string): ParticleSkinColor | null {
  const value = params.get(key)?.trim().toLowerCase();
  if (value === 'palette' || value === 'tint') {
    return 'tint';
  }
  return value === 'marble' || value === 'own' ? 'own' : null;
}
