import type { ImpactEvent } from '../sim/physicsWorld';
import { SETTING_RANGES, type AudioWaveform, type DotpingSettings } from '../sim/settings';
import {
  DEFAULT_ATTACK_CURVE,
  DEFAULT_LOOKAHEAD_MS,
  DEFAULT_STEAL_FADE_MS,
  DEFAULT_TRIGGER_TEST_MODE,
  computeStartOffsets,
  impactEnvelope,
  resolveTriggerTiming,
  type AttackCurve,
  type LookaheadMs,
  type StealFadeMs,
  type TriggerShape,
  type TriggerTestMode,
} from './triggerTiming';
import {
  DEFAULT_AUDIO_OUTPUT,
  speakerGains,
  voicePan,
  type AudioOutput,
} from './stereoOutput';
import { SpinVoice, type SpinSoundTuning } from './spinSound';
import { loadRetriggerWorklet, type PluckMode, type RetriggerState } from './spinRetrigger';
import { SteadyAudioClock, type AudioClockMode } from './steadyClock';

type AudioTuning = Pick<
  DotpingSettings,
  | 'audioBallWaveform'
  | 'audioBallFrequencyHz'
  | 'audioBallFrequencySpread'
  | 'audioBallAttackMs'
  | 'audioBallReleaseMs'
  | 'audioParticleWaveform'
  | 'audioParticleFrequencyHz'
  | 'audioParticleFrequencySpread'
  | 'audioParticleAttackMs'
  | 'audioParticleReleaseMs'
  | 'audioBallVolume'
  | 'audioParticleVolume'
>;

export type AudioDiagnostics = {
  enabled: boolean;
  output: AudioOutput;
  contextState: AudioContextState | 'none' | 'unavailable' | 'error';
  lastResumeStatus: 'not_requested' | 'pending' | 'resolved' | 'rejected' | 'skipped_disabled';
  resumeAttempts: number;
  resumeSuccesses: number;
  resumeFailures: number;
  voiceReleaseFallbacks: number;
  stolenVoices: number;
  stolenVoicesPerSecond: number;
  stealReleaseMs: number;
  lookaheadMs: number;
  contextSampleRate: number;
  baseLatencyMs: number;
  outputLatencyMs: number;
  clockStepMs: number;
  clockStepMaxMs: number;
  // `?aclock=`: how the frame's start time is found (`smooth` or `legacy`).
  audioClock: AudioClockMode;
  // `?worklet=off` turns the AudioWorklet module off; the state it is in.
  worklet: 'off' | RetriggerState;
  // `playbackStats`, where the browser has it.
  playback: {
    underrunEvents: number;
    underrunMs: number;
    totalMs: number;
    averageLatencyMs: number;
  } | null;
  // The output's chunk (time-weighted median clock advance), ms.
  clockChunkMs: number;
  // Share of recent frames that saw `currentTime` stand still.
  clockStallShare: number;
  // Whether the output is coarse (`SteadyAudioClock.isCoarse`).
  clockCoarse: boolean;
  // The lookahead the last frame used, ms (`smooth` adds its margin).
  lookaheadUsedMs: number;
  // How far the last frame's clock was ahead of `currentTime`, ms.
  clockLeadMs: number;
  activeVoices: number;
  maxVoices: number;
  activeBallVoices: number;
  maxBallVoices: number;
  activeParticleVoices: number;
  maxParticleVoices: number;
  triggerTestMode: TriggerTestMode;
  triggerShape: TriggerShape;
  startSpreadMs: number;
  maxTriggersPerFrame: number;
  reservedBallTriggersPerFrame: number;
  maxBallTriggersPerFrame: number;
  maxParticleTriggersPerFrame: number;
  ballWaveform: AudioWaveform;
  ballFrequencyHz: number;
  ballFrequencySpread: number;
  ballReleaseMs: number;
  ballFrequencyCursor: number;
  particleWaveform: AudioWaveform;
  particleFrequencyHz: number;
  particleFrequencySpread: number;
  particleReleaseMs: number;
  particleFrequencyCursor: number;
  ballAttackMs: number;
  particleAttackMs: number;
  attackCurve: AttackCurve;
  lastRawImpacts: number;
  lastSelectedImpacts: number;
  lastSelectedBallVoices: number;
  lastSelectedParticleVoices: number;
  lastStartedVoices: number;
  lastStartedBallVoices: number;
  lastStartedParticleVoices: number;
  lastStolenBallVoices: number;
  lastStolenParticleVoices: number;
  lastSkippedVoiceCap: number;
  lastGainMin: number;
  lastGainMax: number;
  lastGainAverage: number;
  lastSelectedEnergyMin: number;
  lastSelectedEnergyMax: number;
  activeGainUpperBound: number;
  maxActiveGainUpperBound: number;
  possibleClipFrames: number;
  silentFramesSoundDisabled: number;
  silentFramesContextNotRunning: number;
  silentFramesNoSelectedImpacts: number;
  silentFramesVoiceCapFull: number;
};

type FrameAudioDiagnostics = Pick<
  AudioDiagnostics,
  | 'lastRawImpacts'
  | 'lastSelectedImpacts'
  | 'lastSelectedBallVoices'
  | 'lastSelectedParticleVoices'
  | 'lastStartedVoices'
  | 'lastStartedBallVoices'
  | 'lastStartedParticleVoices'
  | 'lastStolenBallVoices'
  | 'lastStolenParticleVoices'
  | 'lastSkippedVoiceCap'
  | 'lastGainMin'
  | 'lastGainMax'
  | 'lastGainAverage'
  | 'lastSelectedEnergyMin'
  | 'lastSelectedEnergyMax'
>;

type ActiveVoice = {
  id: number;
  family: AudioFamily;
  oscillator: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  // Only in stereo output.
  panner: StereoPannerNode | null;
  // Share of the voice on each speaker (1 and 1 in mono).
  leftShare: number;
  rightShare: number;
  fallbackTimer: number;
  startedAt: number;
  durationSeconds: number;
  volume: number;
  released: boolean;
};

type AudioFamily = 'ball' | 'particle';

type PlaybackStatsLike = {
  underrunEvents?: number;
  underrunDuration?: number;
  totalDuration?: number;
  averageLatency?: number;
};

type VoiceRequest = {
  family: AudioFamily;
  impact: ImpactEvent;
  impactIndex: number;
};

type FamilyTuning = {
  waveform: AudioWaveform;
  frequencyHz: number;
  frequencySpread: number;
  // `Release`: the fall of each voice from its peak to silence, ms.
  releaseMs: number;
  // `Attack`: the rise of each voice, ms. A voice lasts `Attack` + `Release`.
  attackMs: number;
  // `Volume`: a gain factor on every voice of the family (0 = `Off`).
  volume: number;
  frequencyTable: number[];
  frequencyCursor: number;
};

const [MIN_FREQUENCY_HZ, MAX_FREQUENCY_HZ] = SETTING_RANGES.audioFrequencyHz;
const [MIN_FREQUENCY_SPREAD, MAX_FREQUENCY_SPREAD] = SETTING_RANGES.audioFrequencySpread;
const [MIN_ATTACK_MS, MAX_ATTACK_MS] = SETTING_RANGES.audioAttackMs;
const [MIN_RELEASE_MS, MAX_RELEASE_MS] = SETTING_RANGES.audioReleaseMs;
const FREQUENCY_TABLE_SIZE = 18;
const SILENCE_GAIN = 0.0001;
const STOLEN_RATE_WINDOW_MS = 1000;
const MIN_IMPACT_GAIN = 0.0001;
const MAX_IMPACT_GAIN = 0.05;
const TABLE_SHAPE = [
  0, 0.37, 0.74, 0.16, 0.53, 0.9, 0.29, 0.66, 1,
  0.08, 0.45, 0.82, 0.21, 0.58, 0.95, 0.34, 0.71, 0.5,
];

export class AudioEngine {
  private context: AudioContext | null = null;
  private enabled = true;
  private output: AudioOutput = DEFAULT_AUDIO_OUTPUT;
  private voices = 0;
  private activeVoices: ActiveVoice[] = [];
  private voiceId = 0;
  private ballTuning: FamilyTuning = createFamilyTuning('triangle', 4000, 1, 149);
  private particleTuning: FamilyTuning = createFamilyTuning('sine', 4000, 1, 149);
  private readonly maxBallVoices = 4;
  private readonly maxParticleVoices = 16;
  private readonly maxTriggersPerFrame = 8;
  private readonly maxBallTriggersPerFrame = 1;
  private triggerTestMode: TriggerTestMode = DEFAULT_TRIGGER_TEST_MODE;
  private stealReleaseSeconds = DEFAULT_STEAL_FADE_MS / 1000;
  private attackCurve: AttackCurve = DEFAULT_ATTACK_CURVE;
  private lookaheadSeconds = DEFAULT_LOOKAHEAD_MS / 1000;
  // The output's clock as seen by the page, and each frame's start time.
  private readonly clock = new SteadyAudioClock();
  private lastLookaheadUsedSeconds = DEFAULT_LOOKAHEAD_MS / 1000;
  private lastClockLeadSeconds = 0;
  private stolenTimestamps: number[] = [];
  private frameSequence = 0;
  private lastResumeStatus: AudioDiagnostics['lastResumeStatus'] = 'not_requested';
  private resumeAttempts = 0;
  private resumeSuccesses = 0;
  private resumeFailures = 0;
  private voiceReleaseFallbacks = 0;
  private stolenVoices = 0;
  private maxActiveGainUpperBound = 0;
  private possibleClipFrames = 0;
  private silentFramesSoundDisabled = 0;
  private silentFramesContextNotRunning = 0;
  private silentFramesNoSelectedImpacts = 0;
  private silentFramesVoiceCapFull = 0;
  private lastFrame: FrameAudioDiagnostics = createEmptyFrameDiagnostics();
  // The spin sound's two oscillators, outside the impact voices' places.
  private spinVoice: SpinVoice | null = null;
  // `Retrigger`'s worklet: loaded once the context is made; false until then
  // and where it cannot load (the voice then plays without plucks).
  private retriggerState: RetriggerState = 'loading';
  private get retriggerReady() {
    return this.retriggerState === 'ready';
  }
  // What fires a pluck (`?pluck=rate` keeps 0.5.0's plucks); the app sets it
  // from the URL.
  pluckMode: PluckMode = 'peg';
  // `?worklet=off`: never load the AudioWorklet module (set before sound
  // starts; diagnostic).
  workletAllowed = true;
  // Chrome's `AudioContext.playbackStats` (formerly `playoutStats`): how often
  // and how long the output ran short since the context started. Null where
  // the browser has neither.
  private playbackStats(): AudioDiagnostics['playback'] {
    const context = this.context as (AudioContext & {
      playbackStats?: PlaybackStatsLike;
      playoutStats?: PlaybackStatsLike;
    }) | null;
    const stats = context?.playbackStats ?? context?.playoutStats;
    if (!stats || typeof stats.underrunEvents !== 'number') {
      return null;
    }
    return {
      underrunEvents: stats.underrunEvents,
      underrunMs: (stats.underrunDuration ?? Number.NaN) * 1000,
      totalMs: (stats.totalDuration ?? Number.NaN) * 1000,
      averageLatencyMs: (stats.averageLatency ?? Number.NaN) * 1000,
    };
  }

  get activeVoiceCount() {
    return this.voices;
  }

  private get maxVoices() {
    return this.maxBallVoices + this.maxParticleVoices;
  }

  get contextState(): string {
    return this.context?.state ?? 'none';
  }

  getDiagnostics(): AudioDiagnostics {
    const activeGainUpperBound = this.estimateActiveGainUpperBound();
    this.maxActiveGainUpperBound = Math.max(this.maxActiveGainUpperBound, activeGainUpperBound);
    if (activeGainUpperBound >= 1) {
      this.possibleClipFrames += 1;
    }

    return {
      enabled: this.enabled,
      output: this.output,
      contextState: this.context?.state ?? 'none',
      lastResumeStatus: this.lastResumeStatus,
      resumeAttempts: this.resumeAttempts,
      resumeSuccesses: this.resumeSuccesses,
      resumeFailures: this.resumeFailures,
      voiceReleaseFallbacks: this.voiceReleaseFallbacks,
      stolenVoices: this.stolenVoices,
      stolenVoicesPerSecond: this.stolenVoicesPerSecond(),
      stealReleaseMs: this.stealReleaseSeconds * 1000,
      lookaheadMs: this.lookaheadSeconds * 1000,
      contextSampleRate: this.context?.sampleRate ?? 0,
      baseLatencyMs: (this.context?.baseLatency ?? Number.NaN) * 1000,
      outputLatencyMs: (this.context?.outputLatency ?? Number.NaN) * 1000,
      clockStepMs: this.clock.lastStep * 1000,
      clockStepMaxMs: this.clock.maxStep * 1000,
      audioClock: this.clock.mode,
      worklet: this.workletAllowed ? this.retriggerState : 'off',
      playback: this.playbackStats(),
      clockChunkMs: this.clock.chunk * 1000,
      clockStallShare: this.clock.stallShare,
      clockCoarse: this.clock.isCoarse(this.lookaheadSeconds),
      lookaheadUsedMs: this.lastLookaheadUsedSeconds * 1000,
      clockLeadMs: this.lastClockLeadSeconds * 1000,
      activeVoices: this.voices,
      maxVoices: this.maxVoices,
      activeBallVoices: this.activeVoiceCountByFamily('ball'),
      maxBallVoices: this.maxBallVoices,
      activeParticleVoices: this.activeVoiceCountByFamily('particle'),
      maxParticleVoices: this.maxParticleVoices,
      triggerTestMode: this.triggerTestMode,
      triggerShape: this.triggerTiming().shape,
      startSpreadMs: this.triggerTiming().spreadMs,
      maxTriggersPerFrame: this.maxTriggersPerFrame,
      reservedBallTriggersPerFrame: this.maxBallTriggersPerFrame,
      maxBallTriggersPerFrame: this.maxBallTriggersPerFrame,
      maxParticleTriggersPerFrame: Math.max(0, this.maxTriggersPerFrame - this.maxBallTriggersPerFrame),
      ballWaveform: this.ballTuning.waveform,
      ballFrequencyHz: this.ballTuning.frequencyHz,
      ballFrequencySpread: this.ballTuning.frequencySpread,
      ballReleaseMs: this.ballTuning.releaseMs,
      ballFrequencyCursor: this.ballTuning.frequencyCursor,
      particleWaveform: this.particleTuning.waveform,
      particleFrequencyHz: this.particleTuning.frequencyHz,
      particleFrequencySpread: this.particleTuning.frequencySpread,
      particleReleaseMs: this.particleTuning.releaseMs,
      particleFrequencyCursor: this.particleTuning.frequencyCursor,
      ballAttackMs: this.ballTuning.attackMs,
      particleAttackMs: this.particleTuning.attackMs,
      attackCurve: this.attackCurve,
      lastRawImpacts: this.lastFrame.lastRawImpacts,
      lastSelectedImpacts: this.lastFrame.lastSelectedImpacts,
      lastSelectedBallVoices: this.lastFrame.lastSelectedBallVoices,
      lastSelectedParticleVoices: this.lastFrame.lastSelectedParticleVoices,
      lastStartedVoices: this.lastFrame.lastStartedVoices,
      lastStartedBallVoices: this.lastFrame.lastStartedBallVoices,
      lastStartedParticleVoices: this.lastFrame.lastStartedParticleVoices,
      lastStolenBallVoices: this.lastFrame.lastStolenBallVoices,
      lastStolenParticleVoices: this.lastFrame.lastStolenParticleVoices,
      lastSkippedVoiceCap: this.lastFrame.lastSkippedVoiceCap,
      lastGainMin: this.lastFrame.lastGainMin,
      lastGainMax: this.lastFrame.lastGainMax,
      lastGainAverage: this.lastFrame.lastGainAverage,
      lastSelectedEnergyMin: this.lastFrame.lastSelectedEnergyMin,
      lastSelectedEnergyMax: this.lastFrame.lastSelectedEnergyMax,
      activeGainUpperBound,
      maxActiveGainUpperBound: this.maxActiveGainUpperBound,
      possibleClipFrames: this.possibleClipFrames,
      silentFramesSoundDisabled: this.silentFramesSoundDisabled,
      silentFramesContextNotRunning: this.silentFramesContextNotRunning,
      silentFramesNoSelectedImpacts: this.silentFramesNoSelectedImpacts,
      silentFramesVoiceCapFull: this.silentFramesVoiceCapFull,
    };
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) {
      this.stopSpin();
    }
  }

  // The spin sound, once a frame: the Ball's spin (rad/s), the tuning,
  // where the Ball is across the table (`impactPan`, used in stereo) and its
  // angle (rad, for the pegs). It runs outside the impact voices' places, so
  // impacts never cut it off.
  playSpin(spin: number, tuning: SpinSoundTuning, place: number, angle: number) {
    if (!this.enabled || tuning.choice === 'off') {
      this.stopSpin();
      return;
    }
    const context = this.context;
    if (!context || context.state !== 'running') {
      return;
    }
    // `Output` changed while it sounds: the voice is made again for the new
    // output (impacts take it from their next start).
    const stereo = this.output === 'stereo';
    // So is a voice made before `Retrigger`'s worklet was loaded, and one
    // whose worklet failed (then without plucks, and the overlay says so).
    if (this.spinVoice?.pluckFailed) {
      this.retriggerState = 'unavailable';
    }
    if (this.spinVoice && (this.spinVoice.stereo !== stereo || this.spinVoice.retrigger !== this.retriggerReady
      || this.spinVoice.pluck !== this.pluckMode)) {
      this.stopSpin();
    }
    this.spinVoice ??= new SpinVoice(context, context.destination, stereo, this.retriggerReady, this.pluckMode);
    this.spinVoice.update(spin, tuning, place, angle);
  }

  // Whether `Retrigger` can pluck (its worklet loaded), for the overlay.
  get retrigger(): RetriggerState {
    return this.retriggerState;
  }

  // The spin sound's total gain now (0 when silent).
  get spinLevel(): number {
    return this.spinVoice?.level ?? 0;
  }

  // The spin sound's panner value now; null in mono or while it is silent.
  get spinPan(): number | null {
    return this.spinVoice?.pan ?? null;
  }

  // Fades the spin sound out. The next `playSpin` starts it again; the app
  // calls this when its frame loop stops (a hidden page, a paused loop), or
  // the voice would hold its last tone.
  stopSpin() {
    this.spinVoice?.stop();
    this.spinVoice = null;
  }

  // Applies to voices started from now on; a sounding voice keeps its place.
  setOutput(output: AudioOutput) {
    this.output = output;
  }

  setTriggerTestMode(mode: TriggerTestMode) {
    this.triggerTestMode = mode;
  }

  setStealFadeMs(fadeMs: StealFadeMs) {
    this.stealReleaseSeconds = Math.max(fadeMs, 0) / 1000;
  }

  setAttackCurve(curve: AttackCurve) {
    this.attackCurve = curve;
  }

  setLookaheadMs(lookaheadMs: LookaheadMs) {
    this.lookaheadSeconds = Math.max(lookaheadMs, 0) / 1000;
  }

  // `smooth` by default; `?aclock=legacy` keeps the plain
  // `currentTime + lookahead` anchor.
  get audioClockMode(): AudioClockMode {
    return this.clock.mode;
  }

  set audioClockMode(mode: AudioClockMode) {
    this.clock.mode = mode;
  }

  private triggerTiming() {
    return resolveTriggerTiming(this.triggerTestMode);
  }

  private stolenVoicesPerSecond() {
    const cutoff = performance.now() - STOLEN_RATE_WINDOW_MS;
    let first = 0;
    while (first < this.stolenTimestamps.length && this.stolenTimestamps[first] < cutoff) {
      first += 1;
    }
    if (first > 0) {
      this.stolenTimestamps.splice(0, first);
    }
    return this.stolenTimestamps.length;
  }

  setTuning(settings: AudioTuning) {
    this.ballTuning = updateFamilyTuning(this.ballTuning, {
      waveform: settings.audioBallWaveform,
      frequencyHz: settings.audioBallFrequencyHz,
      frequencySpread: settings.audioBallFrequencySpread,
      releaseMs: settings.audioBallReleaseMs,
      attackMs: settings.audioBallAttackMs,
      volume: settings.audioBallVolume,
    });
    this.particleTuning = updateFamilyTuning(this.particleTuning, {
      waveform: settings.audioParticleWaveform,
      frequencyHz: settings.audioParticleFrequencyHz,
      frequencySpread: settings.audioParticleFrequencySpread,
      releaseMs: settings.audioParticleReleaseMs,
      attackMs: settings.audioParticleAttackMs,
      volume: settings.audioParticleVolume,
    });
  }

  unlock() {
    if (!this.enabled) {
      this.lastResumeStatus = 'skipped_disabled';
      return;
    }

    const context = this.ensureContext();
    // iOS WebKit also reports a non-standard `interrupted` state, for example
    // after the page returns from the background.
    if (context.state !== 'running' && context.state !== 'closed') {
      this.lastResumeStatus = 'pending';
      this.resumeAttempts += 1;
      context.resume()
        .then(() => {
          this.lastResumeStatus = 'resolved';
          this.resumeSuccesses += 1;
        })
        .catch(() => {
          this.lastResumeStatus = 'rejected';
          this.resumeFailures += 1;
        });
    }
  }

  playImpacts(impacts: ImpactEvent[]) {
    this.lastFrame = {
      ...createEmptyFrameDiagnostics(),
      lastRawImpacts: impacts.length,
    };
    // How far `currentTime` moves between frames: the audio chunk size seen
    // by the main thread on this device (`audio/steadyClock.ts`).
    if (this.context) {
      this.clock.observe(this.context.currentTime, performance.now());
    }

    if (!this.enabled) {
      if (impacts.length > 0) {
        this.silentFramesSoundDisabled += 1;
      }
      return;
    }

    if (impacts.length === 0) {
      return;
    }

    const context = this.ensureContext();
    if (context.state !== 'running') {
      this.silentFramesContextNotRunning += 1;
      return;
    }

    const selected = this.selectVoiceRequests(impacts);
    this.lastFrame.lastSelectedImpacts = selected.length;
    this.lastFrame.lastSelectedBallVoices = selected.filter(
      (request) => request.family === 'ball',
    ).length;
    this.lastFrame.lastSelectedParticleVoices = selected.length
      - this.lastFrame.lastSelectedBallVoices;
    this.recordSelectedEnergyDiagnostics(selected.map((request) => request.impact));

    if (selected.length === 0) {
      this.silentFramesNoSelectedImpacts += 1;
      return;
    }

    const startOffsets = this.voiceStartOffsets(selected);
    // Every event of this frame is scheduled from one anchor that lies ahead of
    // audio the browser may already have rendered. The anchor moves on with
    // the page's time between clock advances (`audio/steadyClock.ts`).
    const reading = this.clock.read(context.currentTime, this.lookaheadSeconds);
    const anchor = reading.anchor;
    this.lastLookaheadUsedSeconds = reading.lookahead;
    this.lastClockLeadSeconds = reading.carried;
    const gains: number[] = [];
    for (let index = 0; index < selected.length; index += 1) {
      const request = selected[index];
      // `Volume` `Off`: the voice is chosen as before but not started, so
      // the other family's choice and timing stay as they were.
      if (!(this.tuningForFamily(request.family).volume > 0)) {
        continue;
      }
      if (this.activeVoiceCountByFamily(request.family) >= this.maxVoicesForFamily(request.family)) {
        const stoleVoice = this.stealVoiceForFamily(request.family, anchor, anchor - context.currentTime);
        if (!stoleVoice) {
          this.lastFrame.lastSkippedVoiceCap = selected.length - index;
          this.recordGainDiagnostics(gains);
          if (this.lastFrame.lastStartedVoices === 0) {
            this.silentFramesVoiceCapFull += 1;
          }
          return;
        }
      }

      if (this.activeVoiceCountByFamily(request.family) >= this.maxVoicesForFamily(request.family)) {
        this.lastFrame.lastSkippedVoiceCap = selected.length - index;
        this.recordGainDiagnostics(gains);
        if (this.lastFrame.lastStartedVoices === 0) {
          this.silentFramesVoiceCapFull += 1;
        }
        return;
      }
      gains.push(this.playPing(
        context,
        request,
        anchor,
        startOffsets.get(request.impactIndex) ?? 0,
      ));
      this.lastFrame.lastStartedVoices += 1;
      if (request.family === 'ball') {
        this.lastFrame.lastStartedBallVoices += 1;
      } else {
        this.lastFrame.lastStartedParticleVoices += 1;
      }
    }

    this.recordGainDiagnostics(gains);
  }

  private ensureContext() {
    if (!this.context) {
      const context = new AudioContext();
      this.context = context;
      if (this.workletAllowed) {
        void loadRetriggerWorklet(context).then((ready) => {
          this.retriggerState = ready ? 'ready' : 'unavailable';
        });
      } else {
        this.retriggerState = 'unavailable';
      }
    }
    return this.context;
  }

  private selectVoiceRequests(impacts: ImpactEvent[]) {
    const entries = impacts
      .map((impact, index) => ({ impact, index }))
      .sort((a, b) => b.impact.energy - a.impact.energy);
    return this.selectFrameCapVoiceRequests(entries);
  }

  private selectFrameCapVoiceRequests(
    entries: Array<{ impact: ImpactEvent; index: number }>,
  ) {
    const selected: VoiceRequest[] = [];
    const selectedKeys = new Set<string>();

    const addRequest = (entry: (typeof entries)[number], family: AudioFamily) => {
      if (selected.length >= this.maxTriggersPerFrame) {
        return false;
      }
      if (this.selectedRequestCountByFamily(selected, family) >= this.maxTriggersForFamily(family)) {
        return false;
      }

      const key = `${entry.index}:${family}`;
      if (selectedKeys.has(key)) {
        return false;
      }

      selected.push({ family, impact: entry.impact, impactIndex: entry.index });
      selectedKeys.add(key);
      return true;
    };

    for (const entry of entries) {
      if (this.selectedRequestCountByFamily(selected, 'ball') >= this.maxBallTriggersPerFrame) {
        break;
      }

      const ballFamily = ballFamilyForImpact(entry.impact);
      if (ballFamily) {
        addRequest(entry, ballFamily);
      }
    }

    for (const entry of entries) {
      for (const family of familiesForImpact(entry.impact)) {
        addRequest(entry, family);
      }
      if (selected.length >= this.maxTriggersPerFrame) {
        break;
      }
    }

    return selected;
  }

  private maxTriggersForFamily(family: AudioFamily) {
    return family === 'ball'
      ? this.maxBallTriggersPerFrame
      : Math.max(0, this.maxTriggersPerFrame - this.maxBallTriggersPerFrame);
  }

  private selectedRequestCountByFamily(requests: VoiceRequest[], family: AudioFamily) {
    return requests.filter((request) => request.family === family).length;
  }

  private playPing(
    context: AudioContext,
    request: VoiceRequest,
    anchor: number,
    startOffsetSeconds: number,
  ) {
    this.voices += 1;

    const now = context.currentTime;
    const startTime = anchor + Math.max(startOffsetSeconds, 0);
    const { family, impact } = request;
    const tuning = this.tuningForFamily(family);
    const envelope = impactEnvelope(tuning.attackMs, tuning.releaseMs);
    const duration = envelope.total;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const filter = context.createBiquadFilter();
    const panner = this.output === 'stereo' ? context.createStereoPanner() : null;
    const shares = speakerGains(this.output, impact.pan);
    const voice: ActiveVoice = {
      id: this.voiceId,
      family,
      oscillator,
      filter,
      gain,
      panner,
      leftShare: shares.left,
      rightShare: shares.right,
      fallbackTimer: 0,
      startedAt: startTime,
      durationSeconds: duration,
      volume: 0,
      released: false,
    };
    this.voiceId += 1;

    oscillator.type = tuning.waveform;
    oscillator.frequency.value = this.nextFrequency(family);
    filter.type = 'lowpass';
    filter.frequency.value = 9000;
    filter.Q.value = 0.35;

    const volume = impactVolume(impact.energy) * tuning.volume;
    voice.volume = volume;
    const attackEnd = startTime + envelope.attack;
    gain.gain.setValueAtTime(SILENCE_GAIN, now);
    if (this.attackCurve === 'linear') {
      gain.gain.setValueAtTime(0, startTime);
      gain.gain.linearRampToValueAtTime(volume, attackEnd);
    } else {
      gain.gain.setValueAtTime(SILENCE_GAIN, startTime);
      gain.gain.exponentialRampToValueAtTime(volume, attackEnd);
    }
    if (attackEnd < startTime + duration) {
      gain.gain.exponentialRampToValueAtTime(SILENCE_GAIN, startTime + duration);
    }

    oscillator.connect(filter);
    filter.connect(gain);
    if (panner) {
      // The place where the sound started; it does not follow the body.
      panner.pan.value = voicePan(impact.pan);
      gain.connect(panner);
      panner.connect(context.destination);
    } else {
      gain.connect(context.destination);
    }

    oscillator.start(startTime);
    oscillator.stop(startTime + duration);
    this.activeVoices.push(voice);
    oscillator.addEventListener('ended', () => this.releaseVoice(voice, false));
    voice.fallbackTimer = window.setTimeout(
      () => this.releaseVoice(voice, true),
      Math.ceil((startTime - now + duration) * 1000) + 250,
    );

    return volume;
  }

  private nextFrequency(family: AudioFamily) {
    const tuning = this.tuningForFamily(family);
    const multiplier = tuning.frequencyTable[tuning.frequencyCursor % tuning.frequencyTable.length]
      ?? 1;
    tuning.frequencyCursor = (tuning.frequencyCursor + 1) % tuning.frequencyTable.length;
    return clamp(tuning.frequencyHz * multiplier, MIN_FREQUENCY_HZ, MAX_FREQUENCY_HZ);
  }

  private tuningForFamily(family: AudioFamily) {
    return family === 'particle' ? this.particleTuning : this.ballTuning;
  }

  private maxVoicesForFamily(family: AudioFamily) {
    return family === 'ball' ? this.maxBallVoices : this.maxParticleVoices;
  }

  private activeVoiceCountByFamily(family: AudioFamily) {
    return this.activeVoices.filter((voice) => voice.family === family).length;
  }

  private voiceStartOffsets(selected: VoiceRequest[]) {
    const offsets = computeStartOffsets(
      selected.map((request) => request.impactIndex),
      this.triggerTiming(),
      this.frameSequence,
    );
    this.frameSequence += 1;
    return offsets;
  }

  private recordSelectedEnergyDiagnostics(selected: ImpactEvent[]) {
    if (selected.length === 0) {
      return;
    }

    let min = Number.POSITIVE_INFINITY;
    let max = 0;
    for (const impact of selected) {
      min = Math.min(min, impact.energy);
      max = Math.max(max, impact.energy);
    }
    this.lastFrame.lastSelectedEnergyMin = min;
    this.lastFrame.lastSelectedEnergyMax = max;
  }

  private recordGainDiagnostics(gains: number[]) {
    if (gains.length === 0) {
      return;
    }

    let min = Number.POSITIVE_INFINITY;
    let max = 0;
    let total = 0;
    for (const gain of gains) {
      min = Math.min(min, gain);
      max = Math.max(max, gain);
      total += gain;
    }
    this.lastFrame.lastGainMin = min;
    this.lastFrame.lastGainMax = max;
    this.lastFrame.lastGainAverage = total / gains.length;
  }

  // `leadSeconds`: how far the anchor lies ahead of `currentTime`.
  private stealVoiceForFamily(family: AudioFamily, anchor: number, leadSeconds: number) {
    const voice = this.oldestVoiceByFamily(family);
    if (!voice) {
      return false;
    }

    this.stolenVoices += 1;
    this.stolenTimestamps.push(performance.now());
    if (family === 'ball') {
      this.lastFrame.lastStolenBallVoices += 1;
    } else {
      this.lastFrame.lastStolenParticleVoices += 1;
    }
    const now = anchor;
    const releaseSeconds = this.stealReleaseSeconds;
    const releaseEnd = now + releaseSeconds;
    const param = voice.gain.gain;
    try {
      if (releaseSeconds <= 0) {
        param.cancelScheduledValues(now);
        param.setValueAtTime(0, now);
      } else if (typeof param.cancelAndHoldAtTime === 'function') {
        // Hold the actual automated gain so the ramp starts without a jump.
        param.cancelAndHoldAtTime(now);
        param.linearRampToValueAtTime(0, releaseEnd);
      } else {
        param.cancelScheduledValues(now);
        param.setValueAtTime(this.estimateVoiceGain(voice, now), now);
        param.linearRampToValueAtTime(0, releaseEnd);
      }
      voice.oscillator.stop(releaseEnd);
    } catch {
      this.releaseVoice(voice, false);
    }
    // Disconnect only after the scheduled fade, which starts at the anchor.
    this.releaseVoice(
      voice,
      false,
      Math.ceil((Math.max(leadSeconds, 0) + releaseSeconds) * 1000) + 20,
    );
    return true;
  }

  private oldestVoiceByFamily(family: AudioFamily) {
    return this.activeVoices.find((voice) => voice.family === family) ?? null;
  }

  private releaseVoice(voice: ActiveVoice, fromFallback: boolean, delayMs = 0) {
    if (voice.released) {
      return;
    }

    voice.released = true;
    window.clearTimeout(voice.fallbackTimer);
    this.activeVoices = this.activeVoices.filter((activeVoice) => activeVoice.id !== voice.id);
    if (fromFallback) {
      this.voiceReleaseFallbacks += 1;
    }
    this.voices = Math.max(0, this.voices - 1);

    if (delayMs > 0) {
      window.setTimeout(() => this.disconnectVoice(voice), delayMs);
      return;
    }

    this.disconnectVoice(voice);
  }

  private disconnectVoice(voice: ActiveVoice) {
    try {
      voice.oscillator.disconnect();
      voice.filter.disconnect();
      voice.gain.disconnect();
      voice.panner?.disconnect();
    } catch {
      // Some browsers may already have disconnected a node when a release path
      // races with the audio-ended callback.
    }
  }

  // The louder speaker's sum, so stereo is judged per speaker (in mono both
  // speakers carry every voice).
  private estimateActiveGainUpperBound() {
    const now = this.context?.currentTime ?? 0;
    let left = 0;
    let right = 0;
    for (const voice of this.activeVoices) {
      const gain = this.estimateVoiceGain(voice, now);
      left += gain * voice.leftShare;
      right += gain * voice.rightShare;
    }
    // The spin sound: its share on each speaker (both in full in mono).
    const spin = this.spinLevel;
    const shares = speakerGains(this.output, this.spinVoice?.place ?? 0);
    return Math.max(left + spin * shares.left, right + spin * shares.right);
  }

  private estimateVoiceGain(voice: ActiveVoice, now: number) {
    const elapsed = Math.max(0, now - voice.startedAt);
    if (elapsed >= voice.durationSeconds) {
      return 0;
    }
    const startGain = Math.max(voice.volume, SILENCE_GAIN);
    const progress = elapsed / Math.max(voice.durationSeconds, 0.001);
    return startGain * (SILENCE_GAIN / startGain) ** progress;
  }

}

function createEmptyFrameDiagnostics(): FrameAudioDiagnostics {
  return {
    lastRawImpacts: 0,
    lastSelectedImpacts: 0,
    lastSelectedBallVoices: 0,
    lastSelectedParticleVoices: 0,
    lastStartedVoices: 0,
    lastStartedBallVoices: 0,
    lastStartedParticleVoices: 0,
    lastStolenBallVoices: 0,
    lastStolenParticleVoices: 0,
    lastSkippedVoiceCap: 0,
    lastGainMin: 0,
    lastGainMax: 0,
    lastGainAverage: 0,
    lastSelectedEnergyMin: 0,
    lastSelectedEnergyMax: 0,
  };
}

function impactVolume(energy: number) {
  const normalized = Math.log1p(Math.max(energy, 0) / 55) / Math.log1p(1800 / 55);
  return Math.min(
    MIN_IMPACT_GAIN + normalized ** 1.25 * (MAX_IMPACT_GAIN - MIN_IMPACT_GAIN),
    MAX_IMPACT_GAIN,
  );
}

function createFrequencyTable(spread: number) {
  if (spread <= 1) {
    return Array.from({ length: FREQUENCY_TABLE_SIZE }, () => 1);
  }

  const logSpread = Math.log(spread);
  return TABLE_SHAPE.map((normalized) => Math.exp(logSpread * normalized));
}

function createFamilyTuning(
  waveform: AudioWaveform,
  frequencyHz: number,
  frequencySpread: number,
  releaseMs: number,
): FamilyTuning {
  const spread = clamp(frequencySpread, MIN_FREQUENCY_SPREAD, MAX_FREQUENCY_SPREAD);
  return {
    waveform,
    frequencyHz: clamp(frequencyHz, MIN_FREQUENCY_HZ, MAX_FREQUENCY_HZ),
    frequencySpread: spread,
    releaseMs: clamp(releaseMs, MIN_RELEASE_MS, MAX_RELEASE_MS),
    attackMs: 1,
    volume: 1,
    frequencyTable: createFrequencyTable(spread),
    frequencyCursor: 0,
  };
}

function updateFamilyTuning(
  current: FamilyTuning,
  next: {
    waveform: AudioWaveform;
    frequencyHz: number;
    frequencySpread: number;
    releaseMs: number;
    attackMs: number;
    volume: number;
  },
): FamilyTuning {
  // `Volume` alone keeps the pitch table and its place.
  const volume = Number.isFinite(next.volume) ? Math.max(next.volume, 0) : 1;
  if (current.volume !== volume) {
    current = { ...current, volume };
  }
  // `Attack` alone, too.
  const attackMs = clamp(next.attackMs, MIN_ATTACK_MS, MAX_ATTACK_MS);
  if (current.attackMs !== attackMs) {
    current = { ...current, attackMs };
  }
  const frequencyHz = clamp(next.frequencyHz, MIN_FREQUENCY_HZ, MAX_FREQUENCY_HZ);
  const frequencySpread = clamp(next.frequencySpread, MIN_FREQUENCY_SPREAD, MAX_FREQUENCY_SPREAD);
  const releaseMs = clamp(next.releaseMs, MIN_RELEASE_MS, MAX_RELEASE_MS);

  if (
    current.waveform === next.waveform &&
    current.frequencyHz === frequencyHz &&
    current.frequencySpread === frequencySpread &&
    current.releaseMs === releaseMs
  ) {
    return current;
  }

  return {
    waveform: next.waveform,
    frequencyHz,
    frequencySpread,
    releaseMs,
    attackMs,
    volume,
    frequencyTable: frequencySpread === current.frequencySpread
      ? current.frequencyTable
      : createFrequencyTable(frequencySpread),
    frequencyCursor: frequencySpread === current.frequencySpread ? current.frequencyCursor : 0,
  };
}

function familiesForImpact(impact: ImpactEvent): AudioFamily[] {
  switch (impact.kind) {
    case 'ball-wall':
      return ['ball'];
    case 'ball-particle':
      return ['ball', 'particle'];
    case 'particle-wall':
    case 'particle-particle':
    default:
      return ['particle'];
  }
}

function ballFamilyForImpact(impact: ImpactEvent): AudioFamily | null {
  return impact.kind === 'ball-wall' || impact.kind === 'ball-particle' ? 'ball' : null;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}
