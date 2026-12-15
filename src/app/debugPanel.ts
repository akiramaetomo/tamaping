import type { AudioDiagnostics } from '../audio/audioEngine';
import type { ParticleDiagnostics, StepMetrics } from '../sim/physicsWorld';
import { DEFAULT_RAPIER_LENGTH_UNIT, type CollisionMode, type GravityMode } from '../sim/settings';
import type { ViewScale } from '../sim/viewScale';
import { physicalTimeLimitMs } from '../sim/physicalEntry';
import { deadZoneShare, tiltAngleDegrees, tiltShare, type DeviceGravity } from '../sim/tilt';
import { PERF_PHASES, type PerfPhase, type PerfSummary } from './frameProfiler';

export type DebugProfile = 'physics' | 'audio' | 'perf';

export type PerfBenchState = {
  id: string;
  modified: boolean;
  elapsedSeconds: number;
};

export type PerfDebugSnapshot = {
  summary: PerfSummary | null;
  bench?: PerfBenchState | null;
  collisionMode: CollisionMode;
  gravityMode: GravityMode;
  // The Gravity shape in use (`gravityShape`): `core` with the Mode card's
  // `Gravity core` (with the radius in use); `fade` is not shown.
  gravityContact?: string;
  gravityCore?: number;
  // `Gravity reaction` on the Mode card; shown only when on.
  gravityReaction?: boolean;
  // `Tilt` (Mode card), shown only while on.
  tilt?: TiltDebug;
  // How the Ball is spun (Ball card); see `spinInputLines`.
  spin?: SpinDebug;
  particleCount: number;
  particleRadius: number;
  // `Size spread`, shown only when above 0: the spread, the smallest and
  // largest dot radius, and the draw (`?pseed=` repeats it).
  particleSizeSpread?: number;
  particleRadiusRange?: { min: number; max: number };
  particleSizeSeed?: number;
  particleRimWidth: number;
  particleBrightnessResponse: number;
  colliderCount: number;
  // Rapier `lengthUnit` (`?lu=`); shown only when it is not the default.
  rapierLengthUnit?: number;
  // Engine for `Independent overlap` particles (`?ov=`).
  overlapEngine?: string;
  // How the TS overlap engine meets a dot (`?bc=`).
  overlapBallContact?: string;
  // `Physical collision` entry: spreading a packed crowd, or dots resting
  // under others (`flow-out` while they are released, `at-limit` while the
  // step has no room under the physics time limit, `field-full` while no
  // free spot is left), and how many rest.
  physicalEntry?: string | null;
  restingDots?: number;
  // `held` with `?entry=held` (the first version of the entry); the
  // default `rest` is not shown.
  physicalEntryMode?: string;
  // Target frame rate behind the physics time limit (`?physfps=`).
  physicalTargetFps?: number;
  // Fixed-step policy (`?step=`), the smoothed simulated/real time ratio, and
  // the smoothed cost of one physics step.
  stepPolicy?: string;
  simSpeed?: number;
  stepCostMs?: number;
  rendererName: string;
  // Canvas multisampling (off by default; `?aa=on` turns it on).
  antialias?: boolean;
  // Dot Rays while on: how they are drawn (`?rays=`) and the device pixels
  // they paint this frame, against square sprites.
  rayFill?: { drawing: string; drawn: number; square: number } | null;
  // Afterglow buffer: `off`, or its texture format while on.
  afterglow?: string;
  devicePixelRatio: number;
  resolution: number;
  viewport: { width: number; height: number };
  // Audio panel `Output`; stereo adds a panner per voice.
  audioOutput?: string;
  view?: ViewScale;
};

export type PhysicsDebugSnapshot = {
  profile: DebugProfile;
  deltaSeconds: number;
  collisionMode: CollisionMode;
  gravityMode: GravityMode;
  gravityContact?: string;
  gravityCore?: number;
  gravityReaction?: boolean;
  // `Tilt` (Mode card), shown only while on.
  tilt?: TiltDebug;
  // How the Ball is spun (Ball card); see `spinInputLines`.
  spin?: SpinDebug;
  particleCount: number;
  // `Size spread`, as on the perf profile; shown only when above 0.
  particleRadius?: number;
  particleSizeSpread?: number;
  particleRadiusRange?: { min: number; max: number };
  particleSizeSeed?: number;
  particleDiagnostics: ParticleDiagnostics;
  fixedStepsLastFrame: number;
  averageStepMs: number;
  lastStepMetrics: StepMetrics;
  impactCount: number;
  activeVoiceCount: number;
  // Audio panel `Output` (`mono` / `stereo`).
  audioOutput?: string;
  view?: ViewScale;
};

export const DEFAULT_DEBUG_PROFILE: DebugProfile = 'physics';
export const DEBUG_COPY_FALLBACK_TEXT = 'dotping_debug\nstatus=not_available';

export function debugProfileFromParams(params: URLSearchParams): DebugProfile {
  const profile = params.get('debugProfile') ?? params.get('dbg');
  if (profile === 'audio') {
    return 'audio';
  }
  if (profile === 'physics') {
    return 'physics';
  }
  if (profile === 'perf') {
    return 'perf';
  }
  if (params.get('debugAudio') === '1') {
    return 'audio';
  }
  return DEFAULT_DEBUG_PROFILE;
}

// Opens the debug overlay from the URL, so devices can be diagnosed without
// touching Settings (any Settings tap grants user activation on iPad).
export function debugVisibleFromParams(params: URLSearchParams) {
  return params.get('debug') === '1'
    || params.get('debugAudio') === '1'
    || params.has('debugProfile')
    || params.has('dbg');
}

export function debugProfileFromLocation(search: string): DebugProfile {
  return debugProfileFromParams(new URLSearchParams(search));
}

// `gravity_contact=core gravity_core=94`; nothing for the default fade.
function gravityContactLines(contact?: string, core?: number) {
  if (contact === 'core') {
    return ['gravity_contact=core', `gravity_core=${Math.round(core ?? 0)}`];
  }
  return [];
}

export type SpinDebug = {
  input: string;
  turnBy: string;
  // `Motor`: the `Spin drive` motor is connected (at 0 it brakes).
  motor: boolean;
  drive: number;
  // `Torque`: the motor's strength (shown while it is connected).
  torque: number;
  ballSpin: number;
  // A held Ball pressed on a wall: the switch (`?wallpress=`), how hard the
  // finger presses now (0 to 1) and the wall's grip (`Wall friction` x the
  // Ball's `Friction`). Shown even when nothing else spins the Ball.
  wallPress?: { setting: string; press: number; grip: number };
};

// `spin_input=twist turn_by=rub motor=on spin_drive=1.20 torque=1.00x
// ball_spin=3.4`;
// nothing while the Ball is spun by nothing but contacts. `turn_by` only
// where it acts (`spinFlick`, `twist`); `spin_drive` whenever the motor is
// connected, 0 included (it brakes).
export function spinInputLines(spin?: SpinDebug) {
  const wall = spin?.wallPress
    ? [wallPressDebugLine(spin.wallPress.setting, spin.wallPress.press, { grip: spin.wallPress.grip })]
    : [];
  if (!spin || (spin.input === 'off' && !spin.motor)) {
    return wall;
  }
  const twoFinger = spin.input === 'spinFlick' || spin.input === 'twist';
  return [
    ...(spin.input !== 'off' ? [`spin_input=${spin.input}`] : []),
    ...(twoFinger ? [`turn_by=${spin.turnBy}`] : []),
    ...(spin.motor ? ['motor=on', `spin_drive=${spin.drive.toFixed(2)}`, `torque=${spin.torque.toFixed(2)}x`] : []),
    `ball_spin=${spin.ballSpin.toFixed(1)}`,
    ...wall,
  ];
}

// A held Ball pressed on a wall, in the main app and `Spin Lab`:
// `wall_press=0.42 grip=0.250` (how hard the finger presses now, 0 to 1,
// and `Wall friction` x the Ball's `Friction`; the spin falls as fast as
// their product). `Spin Lab` adds its `Press strength` (`x3`); ` accel`
// with `?wallpress=accel`; `wall_press=off` with `?wallpress=off`.
export function wallPressDebugLine(
  setting: string,
  press: number,
  extra: { grip?: number; strength?: string } = {},
): string {
  if (setting === 'off') {
    return 'wall_press=off';
  }
  return [
    `wall_press=${press.toFixed(2)}`,
    ...(extra.strength !== undefined ? [extra.strength] : []),
    ...(setting === 'accel' ? ['accel'] : []),
    ...(extra.grip !== undefined ? [`grip=${extra.grip.toFixed(3)}`] : []),
  ].join(' ');
}

// When the frame loop stops on an error, the overlay and Copy Debug say what
// went wrong and where, since a phone's or tablet's console is hard to reach
// (`docs/troubleshooting.md`, `iPad Safari: the Debug Overlay Stops the
// App`). Three lines:
//   frame_loop=paused t=12.3s (press Reset)
//   error=RuntimeError: Unreachable code should not be executed
//   at=wasm x3 < spinDebug DotpingApp.ts:1542:26 < updateDebug DotpingApp.ts:1900:5
export const FRAME_ERROR_MESSAGE_MAX = 200;
export const FRAME_ERROR_FRAMES_MAX = 5;

export function frameLoopErrorLines(error: unknown, secondsSinceOpen: number) {
  const name = error instanceof Error ? error.name : typeof error;
  const rawMessage = error instanceof Error ? error.message : String(error);
  const message = rawMessage.length > FRAME_ERROR_MESSAGE_MAX
    ? `${rawMessage.slice(0, FRAME_ERROR_MESSAGE_MAX)}...`
    : rawMessage;
  const frames = stackFrames(error instanceof Error ? error.stack : undefined);
  return [
    `frame_loop=paused t=${secondsSinceOpen.toFixed(1)}s (press Reset)`,
    `error=${name}: ${message}`,
    ...(frames.length > 0 ? [`at=${frames.join(' < ')}`] : []),
  ];
}

// The innermost frames of a stack, short: function and file:line:col, with
// the page's address and Vite's `?t=` dropped. Safari and Firefox write
// `fn@url:line:col`, Chromium `    at fn (url:line:col)`. A run of
// WebAssembly frames becomes `wasm xN`.
export function stackFrames(stack: string | undefined, max = FRAME_ERROR_FRAMES_MAX) {
  const frames: string[] = [];
  let wasmRun = 0;
  const flushWasm = () => {
    if (wasmRun > 0) {
      frames.push(`wasm x${wasmRun}`);
      wasmRun = 0;
    }
  };
  for (const rawLine of (stack ?? '').split('\n')) {
    const line = rawLine.trim();
    const chromium = /^at (?:(.+?) \()?(.+?)\)?$/.exec(line);
    const webkit = /^([^@\s]*)@(.+)$/.exec(line);
    const match = line.startsWith('at ') ? chromium : webkit;
    if (!match) {
      continue;
    }
    const fn = match[1] ?? '';
    const where = match[2];
    if (/wasm-function|^wasm:|\[wasm code\]/.test(where) || /wasm-function/.test(fn)) {
      wasmRun += 1;
      continue;
    }
    flushWasm();
    if (frames.length >= max) {
      break;
    }
    const file = where
      .replace(/^[a-z]+:\/\/[^/]+/i, '')
      .replace(/\?[^:]*(?=:\d+:\d+$)/, '')
      .split('/')
      .pop() ?? where;
    frames.push(fn ? `${fn} ${file}` : file);
  }
  flushWasm();
  return frames.slice(0, max);
}

// The paused overlay: the last overlay text as it was, with the error lines
// under the build lines (which end with `url=`), so the second line stays
// the build line.
export function withFrameLoopError(lastText: string, errorLines: readonly string[]) {
  const lines = lastText ? lastText.split('\n') : [];
  const urlLine = lines.findIndex((line) => line.startsWith('url='));
  const at = urlLine >= 0 ? urlLine + 1 : Math.min(lines.length, 1);
  return [...lines.slice(0, at), ...errorLines, ...lines.slice(at)].join('\n');
}

export function createPhysicsDebugLines(snapshot: PhysicsDebugSnapshot) {
  const particleDiagnostics = snapshot.particleDiagnostics;
  return [
    'dotping_debug',
    `debug_profile=${snapshot.profile}`,
    `fps=${Math.round(1 / Math.max(snapshot.deltaSeconds, 0.001))}`,
    `particle_model=${particleModelLabel(snapshot.collisionMode)}`,
    `gravity=${gravityLabel(snapshot.gravityMode)}`,
    ...gravityContactLines(snapshot.gravityContact, snapshot.gravityCore),
    ...(snapshot.gravityReaction ? ['gravity_reaction=on'] : []),
    ...tiltLines(snapshot.tilt),
    ...spinInputLines(snapshot.spin),
    `dots=${snapshot.particleCount}`,
    ...((snapshot.particleSizeSpread ?? 0) > 0
      ? [`dot_size=${snapshot.particleRadius ?? 0}${sizeSpreadText(snapshot)}`]
      : []),
    `visible_dots=${particleDiagnostics.visible}`,
    `out_of_bounds_dots=${particleDiagnostics.outOfBounds}`,
    `nonfinite_dots=${particleDiagnostics.nonFinite}`,
    `recovered_dots_last_step=${particleDiagnostics.recoveredLastStep}`,
    `max_dot_speed=${particleDiagnostics.maxSpeed.toFixed(1)}`,
    `max_out_distance=${particleDiagnostics.maxOutOfBoundsDistance.toFixed(1)}`,
    `fixed_steps=${snapshot.fixedStepsLastFrame}`,
    `ms_per_step=${snapshot.averageStepMs.toFixed(2)}`,
    `rapier_length_unit=${snapshot.lastStepMetrics.lengthUnit}`,
    `colliders=${snapshot.lastStepMetrics.colliderCount}`,
    ...(snapshot.lastStepMetrics.overlapEngine
      ? [`overlap_engine=${snapshot.lastStepMetrics.overlapEngine}`]
      : []),
    ...(snapshot.lastStepMetrics.overlapBallContact
      ? [`ball_contact=${snapshot.lastStepMetrics.overlapBallContact}`]
      : []),
    ...physicalEntryLines(
      snapshot.lastStepMetrics.physicalEntry,
      snapshot.lastStepMetrics.restingDots,
      snapshot.lastStepMetrics.physicalEntryMode,
      snapshot.lastStepMetrics.physicalTargetFps,
    ),
    `hits=${snapshot.impactCount}`,
    `voices=${snapshot.activeVoiceCount}`,
    ...(snapshot.audioOutput ? [`audio_output=${snapshot.audioOutput}`] : []),
    ...(snapshot.view ? viewScaleDebugLines(snapshot.view) : []),
  ];
}

// Shown only while they apply, so the usual overlay stays short.
function physicalEntryLines(
  entry: string | null | undefined,
  restingDots: number | undefined,
  mode: string | undefined,
  targetFps?: number,
) {
  const limit = entry && (!mode || mode === 'rest') && targetFps
    ? [`physical_time_limit_ms=${physicalTimeLimitMs(targetFps).toFixed(1)} target_fps=${targetFps}`]
    : [];
  return [
    ...(mode && mode !== 'rest' ? [`physical_entry_mode=${mode}`] : []),
    ...(entry ? [`physical_entry=${entry}`] : []),
    ...limit,
    ...(restingDots ? [`resting_dots=${restingDots}`] : []),
  ];
}

const PERF_PHASE_KEYS: Record<PerfPhase, string> = {
  interval: 'frame_interval_ms',
  tick: 'tick_ms',
  preStep: 'pre_step_ms',
  worldStep: 'world_step_ms',
  postStep: 'post_step_ms',
  snapshot: 'snapshot_ms',
  build: 'build_ms',
  pixiRender: 'pixi_render_ms',
  audio: 'audio_ms',
};

// Perf history (Copy Debug only): one line per closed perf window, so one
// session gives the whole curve without copying several times. 300
// windows of 2 s are 10 minutes; older lines are dropped.
export const PERF_HISTORY_LIMIT = 300;

export function perfHistoryLine(
  seconds: number,
  summary: PerfSummary,
  dots: number,
  rayFill?: { drawn: number } | null,
) {
  const phase = (key: PerfPhase) => summary.phases[key].avg.toFixed(1);
  return [
    `t=${Math.round(seconds)}`,
    `fps=${summary.fps.toFixed(1)}`,
    `interval=${phase('interval')}`,
    `tick=${phase('tick')}`,
    `render=${phase('pixiRender')}`,
    `steps=${summary.stepsAvg.toFixed(2)}`,
    `dots=${dots}`,
    ...(rayFill ? [`ray_mpx=${(rayFill.drawn / 1e6).toFixed(1)}`] : []),
  ].join(' ');
}

// Phase times are per rendered frame; step phases sum every fixed step.
export function createPerfDebugLines(snapshot: PerfDebugSnapshot) {
  const summary = snapshot.summary;
  return [
    'dotping_debug',
    'debug_profile=perf',
    `bench=${snapshot.bench ? `${snapshot.bench.id}${snapshot.bench.modified ? ' (modified)' : ''}` : 'none'}`,
    ...(snapshot.bench ? [`bench_elapsed_s=${snapshot.bench.elapsedSeconds.toFixed(1)}`] : []),
    ...(summary
      ? [
          `perf_window_s=${(summary.windowMs / 1000).toFixed(1)}`,
          `perf_frames=${summary.frames}`,
          `fps=${summary.fps.toFixed(1)}`,
          `frames_over_20ms=${summary.framesOver20Ms}`,
          `frames_over_33ms=${summary.framesOver33Ms}`,
          `steps_per_frame=avg ${summary.stepsAvg.toFixed(2)} max ${summary.stepsMax}`,
          ...(snapshot.stepPolicy
            ? [`step_policy=${snapshot.stepPolicy} sim_speed=${(snapshot.simSpeed ?? 1).toFixed(2)} step_cost_ms=${(snapshot.stepCostMs ?? 0).toFixed(2)}`]
            : []),
          ...PERF_PHASES.map((phase) => {
            const stats = summary.phases[phase];
            return `${PERF_PHASE_KEYS[phase]}=avg ${stats.avg.toFixed(2)} p95 ${stats.p95.toFixed(2)} max ${stats.max.toFixed(2)}`;
          }),
        ]
      : ['perf_status=collecting']),
    `particle_model=${particleModelLabel(snapshot.collisionMode)}`,
    `gravity=${gravityLabel(snapshot.gravityMode)}`,
    ...gravityContactLines(snapshot.gravityContact, snapshot.gravityCore),
    ...(snapshot.gravityReaction ? ['gravity_reaction=on'] : []),
    ...tiltLines(snapshot.tilt),
    ...spinInputLines(snapshot.spin),
    `dots=${snapshot.particleCount}`,
    `dot_size=${snapshot.particleRadius}${sizeSpreadText(snapshot)}`,
    `rim_width=${snapshot.particleRimWidth}`,
    `bright=${snapshot.particleBrightnessResponse}`,
    `colliders=${snapshot.colliderCount}`,
    ...(snapshot.rapierLengthUnit !== undefined && snapshot.rapierLengthUnit !== DEFAULT_RAPIER_LENGTH_UNIT
      ? [`rapier_length_unit=${snapshot.rapierLengthUnit}`]
      : []),
    ...(snapshot.overlapEngine ? [`overlap_engine=${snapshot.overlapEngine}`] : []),
    ...(snapshot.overlapBallContact ? [`ball_contact=${snapshot.overlapBallContact}`] : []),
    ...physicalEntryLines(
      snapshot.physicalEntry,
      snapshot.restingDots,
      snapshot.physicalEntryMode,
      snapshot.physicalTargetFps,
    ),
    `renderer=${snapshot.rendererName}`,
    ...(snapshot.antialias === undefined ? [] : [`antialias=${snapshot.antialias ? 'on' : 'off'}`]),
    ...(snapshot.rayFill
      ? [`rays=${snapshot.rayFill.drawing} fill_mpx=${(snapshot.rayFill.drawn / 1e6).toFixed(1)} square_mpx=${(snapshot.rayFill.square / 1e6).toFixed(1)}`]
      : []),
    ...(snapshot.afterglow ? [`afterglow=${snapshot.afterglow}`] : []),
    `viewport=${Math.round(snapshot.viewport.width)}x${Math.round(snapshot.viewport.height)}`,
    `dpr=${snapshot.devicePixelRatio} resolution=${snapshot.resolution}`,
    ...(snapshot.audioOutput ? [`audio_output=${snapshot.audioOutput}`] : []),
    ...(snapshot.view ? viewScaleDebugLines(snapshot.view) : []),
  ];
}

function viewScaleDebugLines(view: ViewScale) {
  return [
    `view_scale=${view.mode} x${view.scale.toFixed(3)}`,
    `world=${Math.round(view.worldWidth)}x${Math.round(view.worldHeight)}`,
  ];
}

export function createAudioDebugLines(
  audio: AudioDiagnostics,
  profile: DebugProfile,
  deltaSeconds?: number,
  overlapEngine?: string,
  overlapBallContact?: string,
) {
  return [
    'dotping_debug',
    `debug_profile=${profile}`,
    ...(deltaSeconds === undefined
      ? []
      : [`fps=${Math.round(1 / Math.max(deltaSeconds, 0.001))}`]),
    // The engine changes Ball-particle sounds of a resting crowd.
    ...(overlapEngine ? [`overlap_engine=${overlapEngine}`] : []),
    ...(overlapBallContact ? [`ball_contact=${overlapBallContact}`] : []),
    `audio_enabled=${audio.enabled}`,
    `audio_output=${audio.output}`,
    `audio_context=${audio.contextState}`,
    `audio_resume=${audio.lastResumeStatus}`,
    `audio_resume_attempts=${audio.resumeAttempts}`,
    `audio_resume_successes=${audio.resumeSuccesses}`,
    `audio_resume_failures=${audio.resumeFailures}`,
    `audio_voice_release_fallbacks=${audio.voiceReleaseFallbacks}`,
    `audio_stolen_voices=${audio.stolenVoices}`,
    `audio_stolen_per_sec=${audio.stolenVoicesPerSecond}`,
    `audio_steal_release_ms=${audio.stealReleaseMs.toFixed(1)}`,
    `audio_lookahead_ms=${audio.lookaheadMs.toFixed(1)}`,
    `audio_sample_rate=${audio.contextSampleRate}`,
    `audio_base_latency_ms=${formatDiagnosticNumber(audio.baseLatencyMs, 1)}`,
    `audio_output_latency_ms=${formatDiagnosticNumber(audio.outputLatencyMs, 1)}`,
    `audio_clock_step_ms=${formatDiagnosticNumber(audio.clockStepMs, 2)}`,
    `audio_clock_step_max_ms=${formatDiagnosticNumber(audio.clockStepMaxMs, 2)}`,
    `audio_worklet=${audio.worklet}`,
    // Output shortfalls counted by the browser (`AudioContext.playbackStats`).
    audio.playback
      ? `audio_underruns=${audio.playback.underrunEvents}`
        + ` underrun_ms=${formatDiagnosticNumber(audio.playback.underrunMs, 1)}`
        + ` of_ms=${formatDiagnosticNumber(audio.playback.totalMs, 0)}`
        + ` avg_latency_ms=${formatDiagnosticNumber(audio.playback.averageLatencyMs, 1)}`
      : 'audio_underruns=n/a',
    // `?aclock=`: how the frame's start time is found, whether the output
    // renders in coarse chunks, the lookahead used and the clock's lead over
    // `currentTime`.
    `audio_clock=${audio.audioClock} coarse=${audio.clockCoarse ? 'yes' : 'no'}`
      + ` stall=${formatDiagnosticNumber(audio.clockStallShare, 2)}`
      + ` chunk_ms=${formatDiagnosticNumber(audio.clockChunkMs, 2)}`
      + ` lookahead_used_ms=${audio.lookaheadUsedMs.toFixed(1)}`
      + ` lead_ms=${audio.clockLeadMs.toFixed(1)}`,
    `audio_active_voices=${audio.activeVoices}`,
    `audio_max_voices=${audio.maxVoices}`,
    `audio_active_ball_voices=${audio.activeBallVoices}`,
    `audio_max_ball_voices=${audio.maxBallVoices}`,
    `audio_active_particle_voices=${audio.activeParticleVoices}`,
    `audio_max_particle_voices=${audio.maxParticleVoices}`,
    `audio_trigger_test=${audio.triggerTestMode}`,
    `audio_trigger_shape=${audio.triggerShape}`,
    `audio_start_spread_ms=${audio.startSpreadMs.toFixed(1)}`,
    `audio_max_triggers_per_frame=${audio.maxTriggersPerFrame}`,
    `audio_reserved_ball_triggers=${audio.reservedBallTriggersPerFrame}`,
    `audio_max_ball_triggers_per_frame=${audio.maxBallTriggersPerFrame}`,
    `audio_max_particle_triggers_per_frame=${audio.maxParticleTriggersPerFrame}`,
    `audio_ball_wave=${audio.ballWaveform}`,
    `audio_ball_frequency_hz=${audio.ballFrequencyHz.toFixed(1)}`,
    `audio_ball_spread=${audio.ballFrequencySpread.toFixed(2)}`,
    `audio_ball_release_ms=${audio.ballReleaseMs.toFixed(1)}`,
    `audio_ball_frequency_cursor=${audio.ballFrequencyCursor}`,
    `audio_particle_wave=${audio.particleWaveform}`,
    `audio_particle_frequency_hz=${audio.particleFrequencyHz.toFixed(1)}`,
    `audio_particle_spread=${audio.particleFrequencySpread.toFixed(2)}`,
    `audio_particle_release_ms=${audio.particleReleaseMs.toFixed(1)}`,
    `audio_particle_frequency_cursor=${audio.particleFrequencyCursor}`,
    `audio_attack_ms=${audio.ballAttackMs.toFixed(1)}/${audio.particleAttackMs.toFixed(1)}`,
    `audio_attack_curve=${audio.attackCurve}`,
    `audio_raw_impacts=${audio.lastRawImpacts}`,
    `audio_selected_impacts=${audio.lastSelectedImpacts}`,
    `audio_selected_ball_voices=${audio.lastSelectedBallVoices}`,
    `audio_selected_particle_voices=${audio.lastSelectedParticleVoices}`,
    `audio_started_voices=${audio.lastStartedVoices}`,
    `audio_started_ball_voices=${audio.lastStartedBallVoices}`,
    `audio_started_particle_voices=${audio.lastStartedParticleVoices}`,
    `audio_stolen_ball_voices=${audio.lastStolenBallVoices}`,
    `audio_stolen_particle_voices=${audio.lastStolenParticleVoices}`,
    `audio_skipped_voice_cap=${audio.lastSkippedVoiceCap}`,
    `audio_gain_min=${formatDiagnosticNumber(audio.lastGainMin, 4)}`,
    `audio_gain_max=${formatDiagnosticNumber(audio.lastGainMax, 4)}`,
    `audio_gain_avg=${formatDiagnosticNumber(audio.lastGainAverage, 4)}`,
    `audio_active_gain_sum=${formatDiagnosticNumber(audio.activeGainUpperBound, 4)}`,
    `audio_active_gain_max=${formatDiagnosticNumber(audio.maxActiveGainUpperBound, 4)}`,
    `audio_possible_clip=${audio.activeGainUpperBound >= 1}`,
    `audio_possible_clip_frames=${audio.possibleClipFrames}`,
    `audio_energy_min=${formatDiagnosticNumber(audio.lastSelectedEnergyMin, 1)}`,
    `audio_energy_max=${formatDiagnosticNumber(audio.lastSelectedEnergyMax, 1)}`,
    `silent_sound_disabled=${audio.silentFramesSoundDisabled}`,
    `silent_context_not_running=${audio.silentFramesContextNotRunning}`,
    `silent_no_selected_impacts=${audio.silentFramesNoSelectedImpacts}`,
    `silent_voice_cap_full=${audio.silentFramesVoiceCapFull}`,
  ];
}

export function copyTextWithFallback(text: string) {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.top = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);

  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

// Resolves true when the text reached the clipboard by either path.
export async function copyDebugText(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Falls through to the textarea path.
  }
  return copyTextWithFallback(text);
}

// Shows `Copied` on the button that started the copy for a short moment.
export class DebugCopyFeedback {
  private timer = 0;
  private button: HTMLButtonElement | null = null;

  show(sourceButton: HTMLButtonElement) {
    window.clearTimeout(this.timer);
    if (this.button && this.button !== sourceButton) {
      this.reset(this.button);
    }

    const originalText = sourceButton.dataset.defaultText || sourceButton.textContent || 'Copy Debug';
    sourceButton.dataset.defaultText = originalText;
    sourceButton.textContent = 'Copied';
    sourceButton.classList.add('is-confirmed');
    this.button = sourceButton;
    this.timer = window.setTimeout(() => {
      this.reset(sourceButton);
    }, 1200);
  }

  private reset(button: HTMLButtonElement) {
    button.textContent = button.dataset.defaultText || 'Copy Debug';
    button.classList.remove('is-confirmed');
    if (this.button === button) {
      this.button = null;
    }
  }
}

export function particleModelLabel(mode: CollisionMode) {
  return mode === 'collision-physical'
    ? 'Physical collision'
    : 'Independent overlap';
}

export function gravityLabel(mode: GravityMode) {
  switch (mode) {
    case 'gravity':
      return 'Gravity';
    case 'antigravity':
      return 'Anti-gravity';
    case 'none':
    default:
      return 'Zero-G';
  }
}

// `Tilt` for the overlay; `Device` adds the dead zone and the sensor.
export type TiltDebug = {
  mode: string;
  strength: number;
  deadZone?: number;
  // `off | tap | asking | waiting | live | denied | none` (`deviceTilt.ts`).
  sensor?: string;
  // The filtered gravity in screen axes, and the last raw reading.
  gravity?: DeviceGravity | null;
  raw?: { x: number; y: number; z: number } | null;
  // `screen.orientation.angle` (or `window.orientation`) used for the axes.
  screenAngle?: number;
  // The sensor's sign used: 1 W3C (Android), -1 iOS.
  axisSign?: number;
};

// `tilt=fixed g=0.10 dir=90 angle=5.7` while `Tilt` is on. `dir` is the
// pull's direction in screen degrees (0 right, 90 down); `angle` the real
// table's tilt that gives it, absent above `1.00G`. `Device`:
// `tilt=device g=<factor> dead=<deg> share=<0..1> dir=<deg> sensor=<state>`,
// `share` after the dead zone, then `sensor_g=<x>,<y>,<z> screen=<deg>
// sign=<1|-1>`, the raw reading, the screen's turn and the sign used for
// the axes, once there is a reading.
export function tiltLines(tilt?: TiltDebug) {
  if (!tilt || tilt.mode === 'off') {
    return [];
  }
  if (tilt.mode === 'device') {
    const dead = tilt.deadZone ?? 0;
    const reading = tiltShare(tilt.gravity ?? null);
    const share = reading ? deadZoneShare(reading.share, dead).toFixed(2) : '-';
    const dir = reading ? reading.direction.toFixed(0) : '-';
    const lines = [`tilt=device g=${tilt.strength.toFixed(2)} dead=${dead.toFixed(0)} share=${share} dir=${dir} sensor=${tilt.sensor ?? 'off'}`];
    if (tilt.raw) {
      const screenText = (tilt.screenAngle === undefined ? '' : ` screen=${tilt.screenAngle.toFixed(0)}`)
        + (tilt.axisSign === undefined ? '' : ` sign=${tilt.axisSign}`);
      lines.push(`sensor_g=${tilt.raw.x.toFixed(1)},${tilt.raw.y.toFixed(1)},${tilt.raw.z.toFixed(1)}${screenText}`);
    }
    return lines;
  }
  const angle = tiltAngleDegrees(tilt.strength);
  const angleText = angle === null ? '' : ` angle=${angle.toFixed(1)}`;
  return [`tilt=${tilt.mode} g=${tilt.strength.toFixed(2)} dir=90${angleText}`];
}

export function formatDiagnosticNumber(value: number, digits: number) {
  return Number.isFinite(value) ? value.toFixed(digits) : 'n/a';
}

// ` size_spread=0.50 r=5.7-11.3 size_seed=1234` while `Size spread` is on.
function sizeSpreadText(snapshot: {
  particleSizeSpread?: number;
  particleRadiusRange?: { min: number; max: number };
  particleSizeSeed?: number;
}) {
  const spread = snapshot.particleSizeSpread ?? 0;
  if (!(spread > 0)) {
    return '';
  }
  const range = snapshot.particleRadiusRange;
  const radii = range ? ` r=${range.min.toFixed(1)}-${range.max.toFixed(1)}` : '';
  const seed = snapshot.particleSizeSeed !== undefined ? ` size_seed=${snapshot.particleSizeSeed}` : '';
  return ` size_spread=${spread.toFixed(2)}${radii}${seed}`;
}
