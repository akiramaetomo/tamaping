// `Spin Lab`: its scene and its few choices, apart from the page so they can
// be tested. Spec: `The main app and Spin Lab` in `Proposed Ways to Spin the
// Ball (2026-12-03)`.

import {
  BALL_SPIN_INPUTS,
  BALL_TURN_BYS,
  type BallSpinInput,
  type BallTurnBy,
  type HandSpinMode,
} from '../sim/ballHand';
import {
  DEFAULT_SETTINGS,
  SETTING_RANGES,
  type AudioWaveform,
  type BallSkinChoice,
  type DotpingSettings,
  type WallPress,
} from '../sim/settings';
import {
  DEFAULT_SPIN_SOUND_TUNING,
  MIX_RANGE,
  SPIN_SOUND_CHOICES,
  SPIN_SOUND_MARKS,
  clampMarks,
  clampPitchRatio,
  spinSoundChoiceForMarks,
  type NamedSpinSound,
  type SpinSoundChoice,
  type SpinSoundTuning,
} from '../audio/spinSound';
import { clampAttackMs, clampPegs, clampReleaseMs } from '../audio/spinRetrigger';
import { TORQUE_MAX, TORQUE_MIN } from '../sim/spinTurn';
import { clampPressStrength, formatPressStrength } from '../sim/wallFriction';
import { wallPressDebugLine } from '../app/debugPanel';
import { SPIN_SCENE_SETTINGS, ballSkinFromUrl, spinBlurFromUrl, wallPressFromUrl } from '../app/urlSettings';

export const LAB_DOTS_MAX = 5;
// `Wall friction` on: the walls grip the Ball's spin this much (0 to 1).
export const LAB_WALL_FRICTION = 0.5;

// What the lab's bar sets. Nothing is stored; a reload starts again.
export type LabChoice = {
  mode: HandSpinMode;
  // `Motor`: the `Spin drive` motor is connected (off: no load).
  motor: boolean;
  // `Spin drive`: the motor's free speed, rad/s (connected at 0 it brakes).
  drive: number;
  // `Torque`: the motor's strength, 0.1x to 10x (`?torque=`).
  torque: number;
  dots: number;
  swerve: boolean;
  wallFriction: boolean;
  sound: boolean;
  // `?wallpress=off`: a held Ball pressed on a wall is not gripped (the
  // behaviour before 2026-12-04); `?wallpress=accel`: the press of
  // 2026-12-04 (the same acceleration for every Weight). Only from the URL.
  wallPress: WallPress;
  // `Press strength`: a factor on how hard the finger presses a held Ball
  // on a wall, 0.5x to 10x (`?press=`), to find the value the main app's
  // constant should have (spec `Follow-up proposed: tune the press strength
  // in Spin Lab`).
  pressStrength: number;
  // `?skin=swirl` (or `strobe`): the Ball as a glass marble or a strobe
  // disc; `?spinblur=off` keeps a marble sharp. Only from the URL.
  ballSkin: BallSkinChoice;
  ballSkinSpinBlur: 'on' | 'off';
  // The spin sound and its tone (spec `Pitch by marks per turn`).
  spinSound: SpinSoundTuning;
  // The Ball's `Weight` (its mass): the motor spins a heavier Ball up slower.
  weight: number;
  // `Size`: the Ball's radius, px (`?radius=`; 120 since 2026-12-05).
  radius: number;
  // `Spin damping`: shown and set in the Lab, 0 at the start, so the motor
  // reaches its speed at every Weight (`?spindamp=`). The main app's spin
  // scene sets 0.5; the Lab hid it before 2026-12-05.
  spinDamping: number;
};

// The Lab's `Motor speed` reaches as far as the main app's (1000 rpm since
// 2026-12-05, spec `Proposed: a shorter Motor speed scale up to 1000 rpm`):
// the same range, read from the app's table.
export const LAB_SPIN_DRIVE_MAX = SETTING_RANGES.ballSpinDrive[1];
export const LAB_WEIGHTS = [10, 30, 100, 300, 1000] as const;
export const LAB_RADII = [60, 120] as const;
export const LAB_SPIN_DAMPINGS = [0, 0.1, 0.25, 0.5, 1] as const;

// The Lab starts with a spin sound to hear; which one becomes the main
// app's default is decided after listening.
export const LAB_SPIN_SOUND: SpinSoundTuning = {
  ...DEFAULT_SPIN_SOUND_TUNING,
  choice: 'whirr',
  marks: SPIN_SOUND_MARKS.whirr,
};
const WAVEFORMS: readonly AudioWaveform[] = ['sine', 'triangle', 'square', 'sawtooth'];

export const DEFAULT_LAB_CHOICE: LabChoice = {
  mode: { input: 'spinFlick', turnBy: 'grip' },
  motor: false,
  drive: 0,
  torque: 1,
  dots: 3,
  swerve: true,
  wallFriction: true,
  sound: true,
  wallPress: 'on',
  pressStrength: 1,
  ballSkin: 'off',
  ballSkinSpinBlur: 'on',
  spinSound: LAB_SPIN_SOUND,
  weight: 100,
  radius: 120,
  spinDamping: 0,
};

// The start from the URL: `?input=twist&turn=rub&dots=3` (`flick` is
// `spinFlick`). Unknown values keep the default.
export function labChoiceFromUrl(search: string): LabChoice {
  const params = new URLSearchParams(search);
  const rawInput = params.get('input')?.trim();
  const input = rawInput === 'flick' ? 'spinFlick' : rawInput;
  const turn = params.get('turn')?.trim();
  const rawDots = params.get('dots')?.trim() ?? '';
  const dots = rawDots === '' ? Number.NaN : Number(rawDots);
  const rawTorque = params.get('torque')?.trim() ?? '';
  const torque = rawTorque === '' ? Number.NaN : Number(rawTorque);
  const rawPress = params.get('press')?.trim() ?? '';
  const press = rawPress === '' ? Number.NaN : Number(rawPress);
  return {
    ...DEFAULT_LAB_CHOICE,
    mode: {
      input: BALL_SPIN_INPUTS.includes(input as BallSpinInput)
        ? (input as BallSpinInput)
        : DEFAULT_LAB_CHOICE.mode.input,
      turnBy: BALL_TURN_BYS.includes(turn as BallTurnBy)
        ? (turn as BallTurnBy)
        : DEFAULT_LAB_CHOICE.mode.turnBy,
    },
    dots: Number.isInteger(dots) && dots >= 0 && dots <= LAB_DOTS_MAX
      ? dots
      : DEFAULT_LAB_CHOICE.dots,
    torque: Number.isFinite(torque)
      ? Math.min(Math.max(torque, TORQUE_MIN), TORQUE_MAX)
      : DEFAULT_LAB_CHOICE.torque,
    wallPress: wallPressFromUrl(params) ?? DEFAULT_LAB_CHOICE.wallPress,
    pressStrength: Number.isFinite(press) ? clampPressStrength(press) : DEFAULT_LAB_CHOICE.pressStrength,
    ballSkin: ballSkinFromUrl(params) ?? DEFAULT_LAB_CHOICE.ballSkin,
    ballSkinSpinBlur: spinBlurFromUrl(params) ?? DEFAULT_LAB_CHOICE.ballSkinSpinBlur,
    spinSound: spinSoundFromUrl(params),
    weight: LAB_WEIGHTS.find((value) => String(value) === params.get('weight')?.trim()) ?? DEFAULT_LAB_CHOICE.weight,
    radius: LAB_RADII.find((value) => String(value) === params.get('radius')?.trim()) ?? DEFAULT_LAB_CHOICE.radius,
    spinDamping: LAB_SPIN_DAMPINGS.find((value) => String(value) === params.get('spindamp')?.trim())
      ?? DEFAULT_LAB_CHOICE.spinDamping,
  };
}

// `?spinsound=hum&wave1=sawtooth&wave2=square&ratio=1.25&mix=0.5`, and
// `Retrigger`: `?retrig=on&pegs=4&attack=5&release=300` (ms); unknown or
// missing values keep the Lab's start, numbers are held in range.
export function spinSoundFromUrl(params: URLSearchParams): SpinSoundTuning {
  const start = LAB_SPIN_SOUND;
  const choice = params.get('spinsound')?.trim();
  const wave = (key: string, fallback: AudioWaveform) => {
    const value = params.get(key)?.trim();
    return WAVEFORMS.includes(value as AudioWaveform) ? (value as AudioWaveform) : fallback;
  };
  const number = (key: string) => {
    const raw = params.get(key)?.trim() ?? '';
    const value = raw === '' ? Number.NaN : Number(raw);
    return Number.isFinite(value) ? value : null;
  };
  const ratio = number('ratio');
  const mix = number('mix');
  const n = number('n');
  const pegs = number('pegs');
  const attack = number('attack');
  const release = number('release');
  const retrig = params.get('retrig')?.trim();
  // `?n=` sets N (and names it when it is a named one); otherwise a named
  // `?spinsound=` brings its N.
  const named = SPIN_SOUND_CHOICES.includes(choice as SpinSoundChoice) ? (choice as SpinSoundChoice) : start.choice;
  const marks = n !== null
    ? clampMarks(n)
    : named in SPIN_SOUND_MARKS ? SPIN_SOUND_MARKS[named as NamedSpinSound] : start.marks;
  return {
    choice: named === 'off' ? 'off' : spinSoundChoiceForMarks(marks),
    marks,
    wave1: wave('wave1', start.wave1),
    wave2: wave('wave2', start.wave2),
    ratio: ratio === null ? start.ratio : clampPitchRatio(ratio),
    mix: mix === null ? start.mix : Math.min(Math.max(mix, MIX_RANGE[0]), MIX_RANGE[1]),
    volume: start.volume,
    retrigger: retrig === 'on' ? true : retrig === 'off' ? false : start.retrigger,
    pegs: pegs === null ? start.pegs : clampPegs(pegs),
    attackMs: attack === null ? start.attackMs : clampAttackMs(attack),
    releaseMs: release === null ? start.releaseMs : clampReleaseMs(release),
  };
}

// The scene: the main app's spin scene (`?fx=swerve`) with a few large dots.
// The way the fingers spin the Ball is not a setting here; the lab gives it
// to the world (`setHandSpinMode`).
export function labSettings(choice: LabChoice): DotpingSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...SPIN_SCENE_SETTINGS,
    ballSpinByHand: false,
    particleCount: choice.dots,
    particleRadius: 20,
    ballSpinMotor: choice.motor,
    ballSpinDrive: Math.max(-LAB_SPIN_DRIVE_MAX, Math.min(choice.drive, LAB_SPIN_DRIVE_MAX)),
    ballSpinTorque: Math.min(Math.max(choice.torque, TORQUE_MIN), TORQUE_MAX),
    controlBallMass: choice.weight,
    controlBallRadius: choice.radius,
    ballSpinDamping: choice.spinDamping,
    ballSwerve: choice.swerve,
    wallFriction: choice.wallFriction ? LAB_WALL_FRICTION : 0,
    wallPress: choice.wallPress,
    wallPressStrength: clampPressStrength(choice.pressStrength),
    ballSkin: choice.ballSkin,
    ballSkinSpinBlur: choice.ballSkinSpinBlur,
    soundEnabled: choice.sound,
    debug: true,
  };
}

// Every setting in which the Lab may differ from the main app's spin scene
// (`?fx=swerve`: the defaults with `SPIN_SCENE_SETTINGS`), and why. A test
// fails when `labSettings` differs in a setting not named here, so a new
// difference cannot stay silent (`AGENTS.md`, `Physics Changes`, `Lab and
// app differ`). The overlay prints those that differ now (`labDifferenceLine`).
export const LAB_DIFFERENCES = {
  ballSpinByHand: 'the Lab gives the way to spin to the world itself',
  particleCount: '`Dots` on the bar, a few',
  particleRadius: 'large dots, to see them turn',
  controlBallRadius: '`Size` (`?radius=`), 120 at the start',
  ballSpinDamping: '`Spin damping` (`?spindamp=`), 0 at the start',
  controlBallMass: '`Weight` (`?weight=`)',
  ballSpinMotor: '`Motor` on the bar',
  ballSpinDrive: '`Motor speed` on the bar',
  ballSpinTorque: '`Torque` (`?torque=`)',
  ballSwerve: '`Swerve` on the bar',
  wallFriction: '`Wall friction` on the bar: 0.5 or 0',
  wallPress: '`?wallpress=`',
  wallPressStrength: '`Press strength` (`?press=`)',
  ballSkin: '`?skin=`',
  ballSkinSpinBlur: '`?spinblur=`',
  soundEnabled: '`Sound` on the bar',
  debug: 'the overlay is always shown',
} as const satisfies Partial<Record<keyof DotpingSettings, string>>;

// The main app's spin scene, as `Spin Lab` is compared with it.
export function appSpinSceneSettings(): DotpingSettings {
  return { ...DEFAULT_SETTINGS, ...SPIN_SCENE_SETTINGS };
}

// The settings in which this Lab choice differs from the app's spin scene,
// in the order of `DotpingSettings`.
export function labDifferences(choice: LabChoice): Array<{ key: keyof DotpingSettings; lab: unknown; app: unknown }> {
  const lab = labSettings(choice);
  const app = appSpinSceneSettings();
  return (Object.keys(lab) as Array<keyof DotpingSettings>)
    .filter((key) => JSON.stringify(lab[key]) !== JSON.stringify(app[key]))
    .map((key) => ({ key, lab: lab[key], app: app[key] }));
}

// The overlay's line: `lab_vs_app particleCount=3/200 controlBallRadius=120/60 ...`
// (Lab value / app value), leaving out `debug`.
export function labDifferenceLine(choice: LabChoice): string {
  const text = (value: unknown) => (typeof value === 'number'
    ? String(Math.round(value * 1000) / 1000)
    : String(value));
  const parts = labDifferences(choice)
    .filter(({ key }) => key !== 'debug')
    .map(({ key, lab, app }) => `${key}=${text(lab)}/${text(app)}`);
  return `lab_vs_app ${parts.length > 0 ? parts.join(' ') : 'none'}`;
}

// The overlay's line for a held Ball pressed on a wall, as in the main app
// (`wallPressDebugLine`): how hard now (0 to 1, the finger's press), then
// `Press strength` (`x3`), `accel` with `?wallpress=accel` (the press of
// 2026-12-04), and the wall's grip when given; `off` with `?wallpress=off`.
export function wallPressLine(setting: WallPress, press: number, strength = 1, grip?: number): string {
  const factor = `x${formatPressStrength(clampPressStrength(strength)).slice(0, -1)}`;
  return wallPressDebugLine(setting, press, { strength: factor, ...(grip !== undefined ? { grip } : {}) });
}

// The overlay's line for the Ball's own settings, so nothing that changes
// the spin is hidden: `ball_radius=120 weight=100 spin_damping=0`.
export function labBallLine(choice: Pick<LabChoice, 'radius' | 'weight' | 'spinDamping'>): string {
  return `ball_radius=${choice.radius} weight=${choice.weight} spin_damping=${choice.spinDamping}`;
}
