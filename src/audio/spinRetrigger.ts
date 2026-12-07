// `Retrigger` for the spin sound: the Ball carries `Pegs` pegs round its
// rim, and each one plucks the spin voice as it passes. A pluck rises in
// `Attack` and dies away in `Release`; at speed the plucks run together into
// a tone again. Spec: `Proposed: retrigger the spin sound` (2026-12-08).
// Technique: `docs/tech/retrigger-envelope-train.md`.
//
// The plucks must start on the sample, so the envelope runs in an
// `AudioWorklet` (the audio thread), not in the frame loop. Its processor is
// `RetriggerEnvelope` below, sent to the worklet as source text
// (`retriggerWorkletSource`), so the tests run the same code.

// Named knobs (spec `Proposed: retrigger the spin sound`).
// The pluck rate stops rising here (Hz): above it no pluck is heard, only a
// buzz, and a 1 ms attack no longer fits.
export const RETRIGGER_CEILING = 200;
export const PEGS_RANGE = [1, 60] as const;
export const ATTACK_MS_RANGE = [1, 200] as const;
export const RELEASE_MS_RANGE = [10, 2000] as const;
export const DEFAULT_PEGS = 4;
export const DEFAULT_ATTACK_MS = 5;
export const DEFAULT_RELEASE_MS = 300;

export const RETRIGGER_PROCESSOR = 'spin-retrigger';

// The envelope, one sample at a time. Self-contained: it is also sent to the
// worklet as text, so it must not use anything outside itself.
export class RetriggerEnvelope {
  // Never shorter (s): the user's floor for `Attack`, and a floor for a
  // fitted `Release` so its fall stays a number.
  static readonly MIN_ATTACK = 0.001;
  static readonly MIN_RELEASE = 0.0001;
  // While `Retrigger` is off the envelope glides to 1 in this time (s), so
  // turning it off does not click.
  static readonly OFF_GLIDE = 0.005;
  // `Release` is the time to fall to -60 dB.
  static readonly RELEASE_FLOOR = 0.001;
  static readonly CEILING = 200;

  // The `Attack` and `Release` a pluck really has at a rate (Hz): when the
  // two are longer than the time between plucks, both are shortened by the
  // same factor so they fit. `Attack` stays at least 1 ms; when that floor
  // holds it, `Release` takes the rest of the period.
  static fit(attack: number, release: number, rate: number) {
    const a = Math.max(attack, RetriggerEnvelope.MIN_ATTACK);
    const r = Math.max(release, RetriggerEnvelope.MIN_RELEASE);
    const period = rate > 0 ? 1 / Math.min(rate, RetriggerEnvelope.CEILING) : Infinity;
    const scale = Math.min(1, period / (a + r));
    if (scale === 1) {
      return { attack: a, release: r, scale };
    }
    const fittedAttack = Math.max(a * scale, RetriggerEnvelope.MIN_ATTACK);
    return {
      attack: fittedAttack,
      release: Math.max(period - fittedAttack, RetriggerEnvelope.MIN_RELEASE),
      scale,
    };
  }

  // The envelope now (0 to 1) and the pegs' phase (a pluck when it passes 1).
  // At rest the phase is armed at 1, so the first peg after a start plucks at
  // once.
  level = 1;
  phase = 1;
  rising = false;

  constructor(readonly sampleRate: number) {}

  // Fills `out` for one block: `on` 0 or 1, `rate` plucks per second,
  // `attack` and `release` in seconds.
  process(out: Float32Array, on: number, rate: number, attack: number, release: number) {
    const sampleRate = this.sampleRate;
    if (!(on > 0.5)) {
      const step = 1 / (RetriggerEnvelope.OFF_GLIDE * sampleRate);
      for (let i = 0; i < out.length; i += 1) {
        this.level = Math.min(this.level + step, 1);
        out[i] = this.level;
      }
      this.phase = 1;
      this.rising = false;
      return;
    }
    const plucks = Math.min(Math.max(rate, 0), RetriggerEnvelope.CEILING);
    const fitted = RetriggerEnvelope.fit(attack, release, plucks);
    const rise = 1 / (fitted.attack * sampleRate);
    const fall = Math.pow(RetriggerEnvelope.RELEASE_FLOOR, 1 / (fitted.release * sampleRate));
    const advance = plucks / sampleRate;
    // Almost still: arm the next pluck.
    if (plucks < 1e-3) {
      this.phase = 1;
    }
    for (let i = 0; i < out.length; i += 1) {
      if (plucks >= 1e-3) {
        if (this.phase >= 1) {
          this.phase -= Math.floor(this.phase);
          // A pluck starts from where the envelope is (no click).
          this.rising = true;
        }
        this.phase += advance;
      }
      if (this.rising) {
        this.level += rise;
        if (this.level >= 1) {
          this.level = 1;
          this.rising = false;
        }
      } else {
        this.level *= fall;
      }
      out[i] = this.level;
    }
  }
}

// The worklet module: the envelope above, wrapped in a processor with four
// k-rate params, ended by a message `end`.
export function retriggerWorkletSource(): string {
  return `const RetriggerEnvelope = ${RetriggerEnvelope.toString()};
${staticFields()}
class SpinRetriggerProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'on', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'rate', defaultValue: 0, minValue: 0, automationRate: 'k-rate' },
      { name: 'attack', defaultValue: ${DEFAULT_ATTACK_MS / 1000}, minValue: 0, automationRate: 'k-rate' },
      { name: 'release', defaultValue: ${DEFAULT_RELEASE_MS / 1000}, minValue: 0, automationRate: 'k-rate' },
    ];
  }
  constructor() {
    super();
    this.envelope = new RetriggerEnvelope(sampleRate);
    this.ended = false;
    this.port.onmessage = (event) => { if (event.data === 'end') this.ended = true; };
  }
  process(inputs, outputs, parameters) {
    const out = outputs[0] && outputs[0][0];
    if (out) {
      this.envelope.process(out, parameters.on[0], parameters.rate[0], parameters.attack[0], parameters.release[0]);
    }
    return !this.ended;
  }
}
registerProcessor('${RETRIGGER_PROCESSOR}', SpinRetriggerProcessor);
`;
}

// A class's static fields may be compiled outside its text; set them again
// after it, so the worklet's copy has them whatever the compiler did.
function staticFields(): string {
  const fields = ['MIN_ATTACK', 'MIN_RELEASE', 'OFF_GLIDE', 'RELEASE_FLOOR', 'CEILING'] as const;
  return fields.map((name) => `RetriggerEnvelope.${name} = ${RetriggerEnvelope[name]};`).join('\n');
}

// Loads the processor into a context: true when it can be used. False on a
// browser without `AudioWorklet` or a page that is not secure, and on any
// error, so the voice plays without plucks.
export async function loadRetriggerWorklet(context: BaseAudioContext): Promise<boolean> {
  if (typeof AudioWorkletNode === 'undefined' || !context.audioWorklet) {
    return false;
  }
  const url = URL.createObjectURL(new Blob([retriggerWorkletSource()], { type: 'application/javascript' }));
  try {
    await context.audioWorklet.addModule(url);
    return true;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Plucks per second for a spin (rad/s): pegs x turns per second, held at the
// ceiling. The direction of spin does not change it.
export function retriggerRate(spin: number, pegs: number): number {
  return Math.min((pegs * Math.abs(spin)) / (2 * Math.PI), RETRIGGER_CEILING);
}

export function clampPegs(pegs: number): number {
  return Math.round(Math.min(Math.max(pegs, PEGS_RANGE[0]), PEGS_RANGE[1]));
}

export function clampAttackMs(ms: number): number {
  return Math.min(Math.max(ms, ATTACK_MS_RANGE[0]), ATTACK_MS_RANGE[1]);
}

export function clampReleaseMs(ms: number): number {
  return Math.min(Math.max(ms, RELEASE_MS_RANGE[0]), RELEASE_MS_RANGE[1]);
}

// The three sliders. `Pegs`: a log scale in whole numbers (every one up to
// about 24). `Attack` and `Release`: a table of round times, the same steps
// in every decade, as `Motor speed`. A stored time off the table keeps its
// value; its thumb sits at the nearest step.
const TIME_STEPS = [1, 1.5, 2, 3, 4, 5, 6, 8] as const;

function timeTable([low, high]: readonly [number, number]): number[] {
  const table: number[] = [];
  for (let decade = 10 ** Math.floor(Math.log10(low)); decade <= high; decade *= 10) {
    for (const step of TIME_STEPS) {
      const value = Math.round(step * decade * 1000) / 1000;
      if (value >= low && value <= high) {
        table.push(value);
      }
    }
  }
  return table;
}

// 1, 1.5, 2, ... 150, 200 ms and 10, 15, ... 1500, 2000 ms.
export const ATTACK_STEPS_MS = timeTable(ATTACK_MS_RANGE);
export const RELEASE_STEPS_MS = timeTable(RELEASE_MS_RANGE);
export const PEGS_SLIDER_MAX = 100;
export const ATTACK_SLIDER_MAX = ATTACK_STEPS_MS.length - 1;
export const RELEASE_SLIDER_MAX = RELEASE_STEPS_MS.length - 1;

function tableValue(table: readonly number[], step: number): number {
  return table[Math.min(Math.max(Math.round(step), 0), table.length - 1)];
}

function tableStep(table: readonly number[], value: number): number {
  let best = 0;
  for (let i = 1; i < table.length; i += 1) {
    if (Math.abs(Math.log(table[i] / value)) < Math.abs(Math.log(table[best] / value))) {
      best = i;
    }
  }
  return best;
}

function logValue(step: number, max: number, [low, high]: readonly [number, number]) {
  const t = Math.min(Math.max(step, 0), max) / max;
  return low * (high / low) ** t;
}

function logStep(value: number, max: number, [low, high]: readonly [number, number]) {
  return Math.round((Math.log(value / low) / Math.log(high / low)) * max);
}

export function pegsFromSlider(step: number): number {
  return clampPegs(logValue(step, PEGS_SLIDER_MAX, PEGS_RANGE));
}

export function sliderFromPegs(pegs: number): number {
  return logStep(clampPegs(pegs), PEGS_SLIDER_MAX, PEGS_RANGE);
}

export function attackFromSlider(step: number): number {
  return tableValue(ATTACK_STEPS_MS, step);
}

export function sliderFromAttack(ms: number): number {
  return tableStep(ATTACK_STEPS_MS, clampAttackMs(ms));
}

export function releaseFromSlider(step: number): number {
  return tableValue(RELEASE_STEPS_MS, step);
}

export function sliderFromRelease(ms: number): number {
  return tableStep(RELEASE_STEPS_MS, clampReleaseMs(ms));
}

// `5 ms`, `1.2 ms`, `300 ms`.
export function formatMs(ms: number): string {
  return `${ms < 10 ? Number(ms.toFixed(1)) : Math.round(ms)} ms`;
}

export function formatPegs(pegs: number): string {
  return `${pegs} /turn`;
}

export type RetriggerTuning = {
  retrigger: boolean;
  pegs: number;
  attackMs: number;
  releaseMs: number;
};

// Whether the plucks can sound: the worklet is loaded (`ready`), not yet
// (`loading`: before the first touch makes the audio context), or could
// not be (`unavailable`: an old browser or a page that is not secure).
export type RetriggerState = 'ready' | 'loading' | 'unavailable';

// The overlay's part: `retrig=4 A=5ms R=300ms rate=12Hz` (with `fit=0.42`
// while the plucks are shortened to fit), `retrig=off`, or the worklet's
// state when it cannot pluck (`retrig=loading`, `retrig=unavailable`).
export function retriggerText(tuning: RetriggerTuning, spin: number, state: RetriggerState): string {
  if (!tuning.retrigger) {
    return 'retrig=off';
  }
  if (state !== 'ready') {
    return `retrig=${state}`;
  }
  const rate = retriggerRate(spin, tuning.pegs);
  const { scale } = RetriggerEnvelope.fit(tuning.attackMs / 1000, tuning.releaseMs / 1000, rate);
  const fit = scale < 1 ? ` fit=${scale.toFixed(2)}` : '';
  const ms = (value: number) => formatMs(value).replace(' ', '');
  return `retrig=${tuning.pegs} A=${ms(tuning.attackMs)} R=${ms(tuning.releaseMs)}`
    + ` rate=${rate < 10 ? rate.toFixed(1) : Math.round(rate)}Hz${fit}`;
}
