// Where on the audio timeline a frame's impact voices start. Pure and
// DOM-free. Spec: `Proposed Steady Audio Clock for Coarse Output Chunks`;
// technique: `docs/tech/steady-audio-clock.md`.
//
// `AudioContext.currentTime` only moves when the audio thread finishes a
// chunk. On some outputs (the user's phone over Bluetooth with an AudioWorklet
// loaded) a chunk is about 56 to 64 ms: three or four frames then read the
// same `currentTime`, and anchoring each frame at `currentTime + lookahead`
// starts their voices all at one moment, so the crowd's sound turns rough.
//
// `smooth` (default since 2026-12-15): a clock that runs on the page's time,
// never goes back, never falls behind `currentTime`, and is pulled back 1 ms
// per second so it cannot run ahead of the audio clock. Its lead over
// `currentTime` is capped at the largest recent clock advance (the audio
// cannot be more than one advance ahead of what the page sees), so an output
// that stalls (a glitch, a suspended context) leaves no lasting delay. Each
// frame's anchor is that clock plus the lookahead and a margin, on every
// output.
// `legacy` (`?aclock=legacy`): the plain anchor `currentTime + lookahead`.
//
// The stall share and the chunk are measured on every output and shown on
// the audio overlay; neither mode depends on them.

export type AudioClockMode = 'smooth' | 'legacy';

export const DEFAULT_AUDIO_CLOCK_MODE: AudioClockMode = 'smooth';

// Frames (and clock advances) kept to judge the output (about 2 s at 60 fps).
export const CLOCK_STEP_HISTORY = 120;
// Frames needed before the output can be called coarse.
export const MIN_CLOCK_FRAMES = 30;
// Share of frames that see `currentTime` stand still above which the output
// is called coarse (overlay only): there, plain anchors would bunch.
export const COARSE_STALL_SHARE = 0.3;
// `smooth`: margin added to the lookahead, for rendering that runs ahead of
// `currentTime`; how much the clock is slowed so it cannot drift ahead; and
// the lead over `currentTime`, or the frame gap, past which it restarts.
export const SMOOTH_MARGIN_SECONDS = 0.01;
export const SMOOTH_PULL = 0.999;
export const SMOOTH_RESET_SECONDS = 0.2;

export function audioClockModeFromParams(params: URLSearchParams): AudioClockMode {
  const value = params.get('aclock')?.trim().toLowerCase();
  return value === 'legacy' ? value : DEFAULT_AUDIO_CLOCK_MODE;
}

export type ClockReading = {
  // The frame's start time on the audio timeline, seconds.
  anchor: number;
  // The lookahead used, seconds (with `smooth`'s margin).
  lookahead: number;
  // How far the clock was ahead of `currentTime`, seconds (0 for `legacy`).
  carried: number;
  // Whether the output renders in coarse chunks (overlay only).
  coarse: boolean;
};

export class SteadyAudioClock {
  // The last advances of `currentTime`, seconds.
  private steps: number[] = [];
  // Whether each of the last frames saw `currentTime` move.
  private moved: boolean[] = [];
  private lastContextTime = -1;
  // `smooth`: the clock, seconds on the audio timeline, and when it was moved.
  private smoothTime = -1;
  private smoothNowMs = 0;

  constructor(public mode: AudioClockMode = DEFAULT_AUDIO_CLOCK_MODE) {}

  // Once a frame: the context's time and the page's time (ms) now.
  observe(contextTime: number, nowMs: number) {
    if (this.lastContextTime >= 0) {
      const advanced = contextTime > this.lastContextTime;
      if (advanced) {
        this.steps.push(contextTime - this.lastContextTime);
        if (this.steps.length > CLOCK_STEP_HISTORY) {
          this.steps.shift();
        }
      }
      this.moved.push(advanced);
      if (this.moved.length > CLOCK_STEP_HISTORY) {
        this.moved.shift();
      }
    }
    this.lastContextTime = contextTime;
    const elapsed = (nowMs - this.smoothNowMs) / 1000;
    this.smoothNowMs = nowMs;
    if (this.smoothTime < 0 || elapsed > SMOOTH_RESET_SECONDS || elapsed < 0) {
      this.smoothTime = contextTime;
    } else {
      this.smoothTime = Math.max(contextTime, this.smoothTime + elapsed * SMOOTH_PULL);
      if (this.smoothTime - contextTime > SMOOTH_RESET_SECONDS) {
        this.smoothTime = contextTime;
      } else if (this.smoothTime - contextTime > this.maxStep) {
        this.smoothTime = contextTime + this.maxStep;
      }
    }
  }

  get lastStep(): number {
    return this.steps[this.steps.length - 1] ?? Number.NaN;
  }

  get maxStep(): number {
    return this.steps.length > 0 ? Math.max(...this.steps) : Number.NaN;
  }

  // Share of the last frames in which `currentTime` did not move; NaN until
  // enough frames are seen. About 0 on a PC, about 0.5 to 0.7 for 56 to
  // 64 ms chunks under 60 fps.
  get stallShare(): number {
    if (this.moved.length < MIN_CLOCK_FRAMES) {
      return Number.NaN;
    }
    return this.moved.filter((advanced) => !advanced).length / this.moved.length;
  }

  // The output's chunk: the median advance weighted by its length, i.e. the
  // advance that half of the audio time arrived in. Some outputs follow a
  // large advance with a one-quantum one (64 ms, then 2.67 ms on the user's
  // phone over Bluetooth); counted by time, the small ones barely weigh.
  get chunk(): number {
    if (this.steps.length === 0) {
      return Number.NaN;
    }
    const sorted = [...this.steps].sort((a, b) => a - b);
    const total = sorted.reduce((sum, step) => sum + step, 0);
    let covered = 0;
    for (const step of sorted) {
      covered += step;
      if (covered >= total / 2) {
        return step;
      }
    }
    return sorted[sorted.length - 1];
  }

  // Whether the output is coarse: frames often see the clock stand still and
  // its chunk is longer than the selected lookahead. Shown on the overlay.
  isCoarse(lookahead: number): boolean {
    return this.stallShare > COARSE_STALL_SHARE && this.chunk > lookahead;
  }

  // The anchor for a frame, from the same values `observe` was given.
  read(contextTime: number, lookahead: number): ClockReading {
    const coarse = this.isCoarse(lookahead);
    if (this.mode === 'legacy') {
      return { anchor: contextTime + lookahead, lookahead, carried: 0, coarse };
    }
    const base = this.smoothTime >= 0 ? this.smoothTime : contextTime;
    const used = lookahead + SMOOTH_MARGIN_SECONDS;
    return { anchor: base + used, lookahead: used, carried: base - contextTime, coarse };
  }
}
