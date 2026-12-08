// The spin sound: a continuous voice of the Ball while it spins, apart from
// the impact voices. Its pitch is the number of marks that pass per second
// (`N` marks per turn, as a fan's blade count), so it follows the spin as
// the eye sees it. Two oscillators: oscillator 2 at a ratio of oscillator 1's
// pitch, sharing one fixed total loudness with it. Spec: `Pitch by marks per
// turn` in `Proposed: sounds that come with spin`. Technique:
// `docs/tech/ticks-and-buzz.md`.

import type { AudioSpinSound, AudioWaveform, DotpingSettings } from '../sim/settings';
import {
  DEFAULT_ATTACK_MS,
  DEFAULT_PEGS,
  DEFAULT_RELEASE_MS,
  RETRIGGER_PROCESSOR,
  retriggerRate,
  type PluckMode,
  retriggerText,
  type RetriggerState,
  type RetriggerTuning,
} from './spinRetrigger';
import { voicePan } from './stereoOutput';

// `custom`: N set by the slider, off the named values.
export const SPIN_SOUND_CHOICES = ['off', 'hum', 'whirr', 'whistle', 'custom'] as const satisfies readonly AudioSpinSound[];
export type SpinSoundChoice = AudioSpinSound;
export type NamedSpinSound = Exclude<SpinSoundChoice, 'off' | 'custom'>;

// Marks per turn of each named choice.
export const SPIN_SOUND_MARKS: Record<NamedSpinSound, number> = {
  hum: 60,
  whirr: 120,
  whistle: 360,
};

// Named knobs (spec `Pitch by marks per turn`).
// Below this spin (rad/s) the sound is silent.
export const SPIN_SOUND_FLOOR = 0.5;
// The pitch of oscillator 1 stops rising here (Hz).
export const SPIN_SOUND_CEILING = 4000;
// From this spin (rad/s) up the loudness stays level.
export const SPIN_SOUND_FULL = 20;
// The total peak gain of both oscillators at full loudness. The loudest
// impact voice is 0.05; this sits under it.
export const SPIN_SOUND_LEVEL = 0.02;
// Oscillator 2 never goes above this (Hz).
const OSCILLATOR_TOP = 12000;
// How quickly pitch and loudness follow the spin (s, `setTargetAtTime`).
const FOLLOW_SECONDS = 0.03;

export const PITCH_RATIO_RANGE = [0.25, 4] as const;
export const MIX_RANGE = [0, 1] as const;
// `Mix`'s slider, in hundredths.
export const MIX_SLIDER_MAX = 100;

export type SpinSoundTuning = {
  choice: SpinSoundChoice;
  // N, marks per turn (whole numbers, `MARKS_RANGE`); a named choice sets it.
  marks: number;
  wave1: AudioWaveform;
  wave2: AudioWaveform;
  // Oscillator 2's pitch / oscillator 1's pitch.
  ratio: number;
  // Oscillator 2's loudness / oscillator 1's loudness.
  mix: number;
  // `Volume`, a gain factor on the whole voice (1 = 0 dB, 0 = `Off`).
  volume: number;
} & RetriggerTuning;

// `Spin Lab`'s start: `Whirr`, Sawtooth + Square, where the low-speed ticks
// were found. The main app's defaults are a soft hum (`DEFAULT_SETTINGS`).
export const DEFAULT_SPIN_SOUND_TUNING: SpinSoundTuning = {
  choice: 'off',
  marks: SPIN_SOUND_MARKS.whirr,
  wave1: 'sawtooth',
  wave2: 'square',
  ratio: 1.25,
  mix: 0.5,
  volume: 1,
  retrigger: false,
  pegs: DEFAULT_PEGS,
  attackMs: DEFAULT_ATTACK_MS,
  releaseMs: DEFAULT_RELEASE_MS,
};

// The main app's settings as the voice's tuning (Audio card, `Spin` tab).
export function spinSoundTuning(settings: Pick<DotpingSettings,
  | 'audioSpinSound' | 'audioSpinMarks' | 'audioSpinWave1' | 'audioSpinWave2' | 'audioSpinRatio' | 'audioSpinMix'
  | 'audioSpinVolume' | 'audioSpinRetrigger' | 'audioSpinPegs' | 'audioSpinAttackMs' | 'audioSpinReleaseMs'>,
): SpinSoundTuning {
  return {
    choice: settings.audioSpinSound,
    marks: settings.audioSpinMarks,
    wave1: settings.audioSpinWave1,
    wave2: settings.audioSpinWave2,
    ratio: settings.audioSpinRatio,
    mix: settings.audioSpinMix,
    volume: settings.audioSpinVolume,
    retrigger: settings.audioSpinRetrigger,
    pegs: settings.audioSpinPegs,
    attackMs: settings.audioSpinAttackMs,
    releaseMs: settings.audioSpinReleaseMs,
  };
}

// What a choice of `Spin sound` does to the tuning: a named one brings its
// N; `Custom` and `Off` keep the N there is (as in `Spin Lab`).
export function marksForChoice(choice: SpinSoundChoice, marks: number): number {
  return choice in SPIN_SOUND_MARKS ? SPIN_SOUND_MARKS[choice as NamedSpinSound] : marks;
}

// What a move of the N slider does to the choice: `Off` stays off,
// otherwise the named choice of the new N, or `Custom`.
export function choiceForMarksMove(choice: SpinSoundChoice, marks: number): SpinSoundChoice {
  return choice === 'off' ? 'off' : spinSoundChoiceForMarks(marks);
}

// Oscillator 1's pitch (Hz) for a spin (rad/s): marks per second, held at
// the ceiling. The direction of spin does not change it.
export function spinSoundPitch(spin: number, marks: number): number {
  return Math.min((marks * Math.abs(spin)) / (2 * Math.PI), SPIN_SOUND_CEILING);
}

// The share of full loudness (0 to 1): 0 at and below the floor, 1 from
// `SPIN_SOUND_FULL` up. The square root keeps slow spins audible, so the
// last ticks of a Ball running down are heard.
export function spinSoundLoudness(spin: number): number {
  const t = (Math.abs(spin) - SPIN_SOUND_FLOOR) / (SPIN_SOUND_FULL - SPIN_SOUND_FLOOR);
  return Math.sqrt(Math.min(Math.max(t, 0), 1));
}

// The two oscillators' gains: their sum is always `level`, so `Mix` moves
// the balance and never the overall loudness.
export function spinSoundGains(level: number, mix: number): { gain1: number; gain2: number } {
  const m = Math.min(Math.max(mix, MIX_RANGE[0]), MIX_RANGE[1]);
  return { gain1: level / (1 + m), gain2: (level * m) / (1 + m) };
}

// `N`'s slider: a log scale from 1 to 720 marks per turn, whole numbers,
// with detents at the named choices.
export const MARKS_RANGE = [1, 720] as const;
export const MARKS_SLIDER_MAX = 300;
const MARKS_DETENT = 0.03;

export function clampMarks(marks: number): number {
  return Math.round(Math.min(Math.max(marks, MARKS_RANGE[0]), MARKS_RANGE[1]));
}

// The named choice for an N, or `custom`.
export function spinSoundChoiceForMarks(marks: number): SpinSoundChoice {
  const named = (Object.keys(SPIN_SOUND_MARKS) as NamedSpinSound[])
    .find((name) => SPIN_SOUND_MARKS[name] === marks);
  return named ?? 'custom';
}

export function marksFromSlider(step: number): number {
  const t = Math.min(Math.max(step, 0), MARKS_SLIDER_MAX) / MARKS_SLIDER_MAX;
  const [low, high] = MARKS_RANGE;
  const marks = low * (high / low) ** t;
  const detent = Object.values(SPIN_SOUND_MARKS).find((value) => Math.abs(marks / value - 1) < MARKS_DETENT);
  return detent ?? clampMarks(marks);
}

export function sliderFromMarks(marks: number): number {
  const [low, high] = MARKS_RANGE;
  return Math.round((Math.log(clampMarks(marks) / low) / Math.log(high / low)) * MARKS_SLIDER_MAX);
}

// `Pitch ratio`'s slider: a log scale over the range, one step a hundredth
// of an octave, with detents at the just intervals.
export const PITCH_RATIO_SLIDER_MAX = 400;
const DETENT_OCTAVES = 0.025;
export const PITCH_RATIO_DETENTS: readonly (readonly [number, string])[] = [
  [1 / 2, 'octave below'],
  [1, 'unison'],
  [6 / 5, 'minor 3rd'],
  [5 / 4, 'major 3rd'],
  [4 / 3, '4th'],
  [3 / 2, '5th'],
  [5 / 3, 'major 6th'],
  [2, 'octave'],
];

export function clampPitchRatio(ratio: number): number {
  return Math.min(Math.max(ratio, PITCH_RATIO_RANGE[0]), PITCH_RATIO_RANGE[1]);
}

function detentFor(ratio: number) {
  return PITCH_RATIO_DETENTS.find(([value]) => Math.abs(Math.log2(ratio / value)) < DETENT_OCTAVES) ?? null;
}

export function pitchRatioFromSlider(step: number): number {
  const t = Math.min(Math.max(step, 0), PITCH_RATIO_SLIDER_MAX) / PITCH_RATIO_SLIDER_MAX;
  const [low, high] = PITCH_RATIO_RANGE;
  const ratio = low * (high / low) ** t;
  return detentFor(ratio)?.[0] ?? ratio;
}

export function sliderFromPitchRatio(ratio: number): number {
  const [low, high] = PITCH_RATIO_RANGE;
  const t = Math.log(clampPitchRatio(ratio) / low) / Math.log(high / low);
  return Math.round(t * PITCH_RATIO_SLIDER_MAX);
}

// `1.25 · major 3rd`, or the plain number between the detents.
export function formatPitchRatio(ratio: number): string {
  const detent = detentFor(ratio);
  const text = ratio.toFixed(ratio < 1 ? 3 : 2);
  return detent && Math.abs(detent[0] - ratio) < 1e-9 ? `${text} · ${detent[1]}` : text;
}

// The overlay's line: what is sounding now, then `Retrigger`
// (`retrig=...`; `retriggerState` whether its worklet is loaded).
export function spinSoundLine(
  tuning: SpinSoundTuning, spin: number, retriggerState: RetriggerState = 'ready', pluck: PluckMode = 'peg',
): string {
  if (tuning.choice === 'off') {
    return 'spin_sound=off';
  }
  const marks = tuning.marks;
  const pitch = spinSoundPitch(spin, marks);
  const sounding = spinSoundLoudness(spin) > 0;
  return `spin_sound=${tuning.choice} N=${marks} f=${sounding ? Math.round(pitch) : 0}Hz`
    + ` wave=${tuning.wave1}+${tuning.wave2} ratio=${tuning.ratio.toFixed(3)} mix=${tuning.mix.toFixed(2)}`
    + ` ${retriggerText(tuning, spin, retriggerState, pluck)}`;
}

// The overlay's tail after the line: the voice's gain now and, in stereo,
// the panner's value (`pan` null in mono).
export function spinSoundLevelText(level: number, pan: number | null): string {
  // A pan that rounds to zero reads `0.00`, never `-0.00`.
  const panText = pan === null ? '' : ` pan=${(Math.abs(pan) < 0.005 ? 0 : pan).toFixed(2)}`;
  return `level=${level.toFixed(3)}${panText}`;
}

// The main app's overlay: the line, the voice's gain now and its pan, only
// while the sound is on (the Lab always shows its line).
export function spinSoundDebugLines(
  tuning: SpinSoundTuning, spin: number, level: number, pan: number | null, retriggerState: RetriggerState = 'ready',
  pluck: PluckMode = 'peg',
): string[] {
  return tuning.choice === 'off'
    ? []
    : [`${spinSoundLine(tuning, spin, retriggerState, pluck)} ${spinSoundLevelText(level, pan)}`];
}

// The two running oscillators. Made when the sound starts, stopped when it is
// turned off or sound is disabled; pitch, gain and place always glide. In
// stereo one panner after both places the voice where the Ball is across the
// table, by the impacts' rule (spec `Proposed: the spin sound in stereo`).
// With `retrigger` (its worklet loaded) both oscillators pass through one
// more gain, whose gain is the pluck envelope (`spinRetrigger.ts`); the
// envelope is 1 while `Retrigger` is off. Without it the graph is as before.
// The plucks come from the Ball's angle (`pluck` `peg`): each update sends
// it, unwrapped, to the worklet (spec `Proposed: pegs fixed on the Ball`).
export class SpinVoice {
  private readonly oscillator1: OscillatorNode;
  private readonly oscillator2: OscillatorNode;
  private readonly gain1: GainNode;
  private readonly gain2: GainNode;
  private readonly panner: StereoPannerNode | null;
  private readonly pluckGain: GainNode | null = null;
  private readonly plucker: AudioWorkletNode | null = null;
  // The worklet stopped on an error (`processorerror`): the engine then
  // makes the voice again without plucks.
  pluckFailed = false;
  // The total gain last asked for, for the clip estimate.
  level = 0;
  // Where the Ball was last (-1 left wall .. 1 right wall, `impactPan`).
  place = 0;
  private placed = false;
  // The Ball's angle as it turns, without the wrap at +-pi, and the last
  // wrapped angle and time (s) it came from.
  private turned = 0;
  private lastAngle: number | null = null;
  private lastTime = 0;

  constructor(
    private readonly context: AudioContext,
    destination: AudioNode,
    readonly stereo: boolean,
    readonly retrigger = false,
    readonly pluck: PluckMode = 'peg',
  ) {
    this.oscillator1 = context.createOscillator();
    this.oscillator2 = context.createOscillator();
    this.gain1 = context.createGain();
    this.gain2 = context.createGain();
    this.gain1.gain.value = 0;
    this.gain2.gain.value = 0;
    this.panner = stereo ? context.createStereoPanner() : null;
    const end = this.panner ?? destination;
    if (retrigger) {
      // The gain's own value 0, plus the envelope at its input: the
      // envelope is the gain.
      this.pluckGain = context.createGain();
      this.pluckGain.gain.value = 0;
      this.plucker = new AudioWorkletNode(context, RETRIGGER_PROCESSOR, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { pluck },
      });
      this.plucker.addEventListener('processorerror', () => {
        this.pluckFailed = true;
      });
      this.plucker.connect(this.pluckGain.gain);
      this.pluckGain.connect(end);
    }
    const out = this.pluckGain ?? end;
    this.oscillator1.connect(this.gain1).connect(out);
    this.oscillator2.connect(this.gain2).connect(out);
    this.panner?.connect(destination);
    this.oscillator1.start();
    this.oscillator2.start();
  }

  // The panner's value now; null in mono.
  get pan(): number | null {
    return this.panner ? voicePan(this.place) : null;
  }

  // `place`: where the Ball is across the table (`impactPan`); `angle`: the
  // Ball's angle (rad, as drawn, wrapped at +-pi).
  update(spin: number, tuning: SpinSoundTuning, place: number, angle = 0) {
    const now = this.context.currentTime;
    const marks = tuning.choice === 'off' ? 0 : tuning.marks;
    const loudness = marks > 0 ? spinSoundLoudness(spin) : 0;
    this.level = SPIN_SOUND_LEVEL * loudness * Math.max(tuning.volume, 0);
    this.place = place;
    if (this.panner) {
      // The first update puts the voice in place at once; later ones glide.
      if (this.placed) {
        this.panner.pan.setTargetAtTime(voicePan(place), now, FOLLOW_SECONDS);
      } else {
        this.panner.pan.value = voicePan(place);
      }
    }
    this.placed = true;
    const { gain1, gain2 } = spinSoundGains(this.level, tuning.mix);
    if (this.oscillator1.type !== tuning.wave1) {
      this.oscillator1.type = tuning.wave1;
    }
    if (this.oscillator2.type !== tuning.wave2) {
      this.oscillator2.type = tuning.wave2;
    }
    // Silent: keep the last pitch, so the next start glides from there.
    if (loudness > 0) {
      const pitch = Math.max(spinSoundPitch(spin, marks), 1);
      this.oscillator1.frequency.setTargetAtTime(pitch, now, FOLLOW_SECONDS);
      this.oscillator2.frequency.setTargetAtTime(
        Math.min(pitch * clampPitchRatio(tuning.ratio), OSCILLATOR_TOP), now, FOLLOW_SECONDS);
    }
    this.gain1.gain.setTargetAtTime(gain1, now, FOLLOW_SECONDS);
    this.gain2.gain.setTargetAtTime(gain2, now, FOLLOW_SECONDS);
    this.updatePlucks(spin, tuning, loudness > 0, now);
    this.sendAngle(angle, spin, tuning.pegs);
  }

  // The angle's step since the last frame, taken as the one nearest to
  // `spin` x the time, so a spin of more than half a turn a frame is not
  // read backwards.
  private sendAngle(angle: number, spin: number, pegs: number) {
    if (!this.plucker || !Number.isFinite(angle)) {
      return;
    }
    const time = performance.now() / 1000;
    const frame = this.lastAngle === null ? 0 : Math.min(Math.max(time - this.lastTime, 0), 0.1);
    if (this.lastAngle === null) {
      this.turned = angle;
    } else {
      const step = angle - this.lastAngle;
      this.turned += step + 2 * Math.PI * Math.round((spin * frame - step) / (2 * Math.PI));
    }
    this.lastAngle = angle;
    this.lastTime = time;
    this.plucker.port.postMessage({ angle: this.turned, pegs, frame });
  }

  // The pluck rate follows the spin as the pitch does; silent, it falls to 0
  // and the processor arms the next pluck.
  private updatePlucks(spin: number, tuning: SpinSoundTuning, sounding: boolean, now: number) {
    const params = this.plucker?.parameters;
    if (!params) {
      return;
    }
    const param = (name: string) => params.get(name);
    param('on')?.setValueAtTime(tuning.retrigger ? 1 : 0, now);
    param('attack')?.setValueAtTime(tuning.attackMs / 1000, now);
    param('release')?.setValueAtTime(tuning.releaseMs / 1000, now);
    param('rate')?.setTargetAtTime(sounding ? retriggerRate(spin, tuning.pegs) : 0, now, FOLLOW_SECONDS);
  }

  // Fades out, then stops and lets go of the nodes.
  stop() {
    const now = this.context.currentTime;
    this.level = 0;
    this.gain1.gain.setTargetAtTime(0, now, FOLLOW_SECONDS);
    this.gain2.gain.setTargetAtTime(0, now, FOLLOW_SECONDS);
    const end = now + FOLLOW_SECONDS * 8;
    this.oscillator1.stop(end);
    this.oscillator2.stop(end);
    this.oscillator2.addEventListener('ended', () => {
      try {
        this.plucker?.port.postMessage('end');
        this.plucker?.disconnect();
        this.pluckGain?.disconnect();
        this.oscillator1.disconnect();
        this.oscillator2.disconnect();
        this.gain1.disconnect();
        this.gain2.disconnect();
        this.panner?.disconnect();
      } catch {
        // Already disconnected.
      }
    });
  }
}
