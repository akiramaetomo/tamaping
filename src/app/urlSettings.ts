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
// `?bc=sink`, `?entry=held`, `?gc=full`, `?physfps=30`, `?rays=quad`, `?aa=on`,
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
  if (ballContact === 'surface' || ballContact === 'sink' || ballContact === 'impact') {
    settings.overlapBallContact = ballContact;
  }

  const physicalEntryMode = params.get('physicalEntryMode') ?? params.get('entry');
  if (physicalEntryMode === 'rest' || physicalEntryMode === 'held') {
    settings.physicalEntryMode = physicalEntryMode;
  }

  // `?gc=full` (trial): Gravity in full down to contact, over the Mode card's
  // fade or core. The core itself is the Mode card's `Gravity core` now.
  const gravityContact = params.get('gravityContact') ?? params.get('gc');
  if (gravityContact === 'full' || gravityContact === 'auto') {
    settings.gravityContact = gravityContact;
  }

  const gravityApply = params.get('gravityApply') ?? params.get('gapply');
  if (gravityApply === 'auto' || gravityApply === 'force' || gravityApply === 'velocity') {
    settings.gravityApply = gravityApply;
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

// `?skin=swirl|catseye|onionskin|strobe|off` (`ballSkin`); also read by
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

// `?pskin=glass|swirl|catseye|off` (`particleSkin`). Null when absent or
// unknown.
export function particleSkinFromUrl(params: URLSearchParams): ParticleSkinChoice | null {
  const value = params.get('pskin')?.trim().toLowerCase();
  return PARTICLE_SKIN_CHOICES.includes(value as ParticleSkinChoice) ? (value as ParticleSkinChoice) : null;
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
