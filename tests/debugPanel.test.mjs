import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_DEBUG_PROFILE,
  createAudioDebugLines,
  createPerfDebugLines,
  perfHistoryLine,
  PERF_HISTORY_LIMIT,
  createPhysicsDebugLines,
  debugProfileFromLocation,
  debugProfileFromParams,
  debugVisibleFromParams,
  formatDiagnosticNumber,
  frameLoopErrorLines,
  stackFrames,
  withFrameLoopError,
  gravityLabel,
  particleModelLabel,
} from '../.test-build/app/debugPanel.js';

test('debug profile query parsing preserves accepted aliases and fallback order', () => {
  assert.equal(DEFAULT_DEBUG_PROFILE, 'physics');
  assert.equal(debugProfileFromLocation('?debugProfile=audio'), 'audio');
  assert.equal(debugProfileFromLocation('?debugProfile=physics'), 'physics');
  assert.equal(debugProfileFromLocation('?debugProfile=perf'), 'perf');
  assert.equal(debugProfileFromLocation('?dbg=perf'), 'perf');
  assert.equal(debugProfileFromLocation('?dbg=audio'), 'audio');
  assert.equal(debugProfileFromLocation('?debugAudio=1'), 'audio');
  assert.equal(debugProfileFromLocation('?debugProfile=other&debugAudio=1'), 'audio');
  assert.equal(debugProfileFromLocation('?debugProfile=other'), 'physics');

  const params = new URLSearchParams();
  params.set('debugProfile', 'audio');
  params.set('dbg', 'physics');
  assert.equal(debugProfileFromParams(params), 'audio');
});

test('debug overlay opens from the URL only when a debug query is present', () => {
  const visible = (search) => debugVisibleFromParams(new URLSearchParams(search));
  assert.equal(visible(''), false);
  assert.equal(visible('?debug=0'), false);
  assert.equal(visible('?debug=1'), true);
  assert.equal(visible('?debugAudio=1'), true);
  assert.equal(visible('?debugProfile=audio'), true);
  assert.equal(visible('?dbg=physics'), true);
  assert.equal(visible('?dbg=perf'), true);
  assert.equal(visible('?lu=10'), false);
});

test('physics debug lines keep existing labels, order, and numeric formatting', () => {
  assert.equal(particleModelLabel('collision-physical'), 'Physical collision');
  assert.equal(particleModelLabel('independence-overlapping'), 'Independent overlap');
  assert.equal(gravityLabel('none'), 'Zero-G');
  assert.equal(gravityLabel('gravity'), 'Gravity');
  assert.equal(gravityLabel('antigravity'), 'Anti-gravity');

  assert.deepEqual(
    createPhysicsDebugLines({
      profile: 'physics',
      deltaSeconds: 1 / 60,
      collisionMode: 'collision-physical',
      gravityMode: 'antigravity',
      particleCount: 500,
      particleDiagnostics: {
        total: 500,
        visible: 490,
        outOfBounds: 3,
        nonFinite: 1,
        maxSpeed: 123.456,
        maxOutOfBoundsDistance: 9.876,
        recoveredLastStep: 2,
      },
      fixedStepsLastFrame: 2,
      averageStepMs: 0.9876,
      lastStepMetrics: {
        durationMs: 1.23,
        lengthUnit: 10,
        colliderCount: 1004,
      },
      impactCount: 8,
      activeVoiceCount: 12,
    }),
    [
      'dotping_debug',
      'debug_profile=physics',
      'fps=60',
      'particle_model=Physical collision',
      'gravity=Anti-gravity',
      'dots=500',
      'visible_dots=490',
      'out_of_bounds_dots=3',
      'nonfinite_dots=1',
      'recovered_dots_last_step=2',
      'max_dot_speed=123.5',
      'max_out_distance=9.9',
      'fixed_steps=2',
      'ms_per_step=0.99',
      'rapier_length_unit=10',
      'colliders=1004',
      'hits=8',
      'voices=12',
    ],
  );
});

test('audio debug lines keep current diagnostic keys and n/a number formatting', () => {
  assert.equal(formatDiagnosticNumber(Number.NaN, 4), 'n/a');
  assert.equal(formatDiagnosticNumber(0.123456, 4), '0.1235');

  const diagnostics = {
    enabled: true,
    contextState: 'running',
    lastResumeStatus: 'resolved',
    resumeAttempts: 2,
    resumeSuccesses: 1,
    resumeFailures: 1,
    voiceReleaseFallbacks: 3,
    stolenVoices: 4,
    stolenVoicesPerSecond: 3,
    stealReleaseMs: 2,
    lookaheadMs: 20,
    contextSampleRate: 44100,
    baseLatencyMs: 10,
    outputLatencyMs: Number.NaN,
    clockStepMs: 10.1587,
    clockStepMaxMs: 20.3,
    audioClock: 'smooth',
    worklet: 'off',
    playback: { underrunEvents: 3, underrunMs: 12.5, totalMs: 60000, averageLatencyMs: 42 },
    clockChunkMs: 56,
    clockStallShare: 0.7,
    clockCoarse: true,
    lookaheadUsedMs: 74.3,
    clockLeadMs: 31.2,
    activeVoices: 18,
    maxVoices: 20,
    activeBallVoices: 2,
    maxBallVoices: 4,
    activeParticleVoices: 16,
    maxParticleVoices: 16,
    triggerTestMode: 'random-step',
    triggerShape: 'random',
    startSpreadMs: 8,
    maxTriggersPerFrame: 8,
    reservedBallTriggersPerFrame: 1,
    maxBallTriggersPerFrame: 1,
    maxParticleTriggersPerFrame: 7,
    ballWaveform: 'triangle',
    ballFrequencyHz: 440,
    ballFrequencySpread: 1.234,
    ballReleaseMs: 149,
    ballFrequencyCursor: 5,
    particleWaveform: 'sine',
    particleFrequencyHz: 4000,
    particleFrequencySpread: 1,
    particleReleaseMs: 12.34,
    particleFrequencyCursor: 7,
    ballAttackMs: 2,
    particleAttackMs: 30,
    attackCurve: 'linear',
    lastRawImpacts: 20,
    lastSelectedImpacts: 8,
    lastSelectedBallVoices: 1,
    lastSelectedParticleVoices: 7,
    lastStartedVoices: 6,
    lastStartedBallVoices: 1,
    lastStartedParticleVoices: 5,
    lastStolenBallVoices: 1,
    lastStolenParticleVoices: 4,
    lastSkippedVoiceCap: 2,
    lastGainMin: Number.NaN,
    lastGainMax: 0.05,
    lastGainAverage: 0.012345,
    lastSelectedEnergyMin: Number.POSITIVE_INFINITY,
    lastSelectedEnergyMax: 123.45,
    activeGainUpperBound: 1.01,
    maxActiveGainUpperBound: 1.23456,
    possibleClipFrames: 9,
    silentFramesSoundDisabled: 10,
    silentFramesContextNotRunning: 11,
    silentFramesNoSelectedImpacts: 12,
    silentFramesVoiceCapFull: 13,
  };
  const lines = createAudioDebugLines(diagnostics, 'audio');

  assert.ok(!lines.some((line) => line.startsWith('overlap_engine=')));
  assert.ok(createAudioDebugLines(diagnostics, 'audio', 1 / 60, 'js').includes('overlap_engine=js'));
  assert.ok(!lines.some((line) => line.startsWith('ball_contact=')));
  assert.ok(createAudioDebugLines(diagnostics, 'audio', 1 / 60, 'js', 'surface').includes('ball_contact=surface'));

  assert.equal(lines[0], 'dotping_debug');
  assert.equal(lines[1], 'debug_profile=audio');
  assert.ok(lines.includes('audio_context=running'));
  assert.ok(lines.includes('audio_start_spread_ms=8.0'));
  assert.ok(lines.includes('audio_trigger_test=random-step'));
  assert.ok(lines.includes('audio_trigger_shape=random'));
  assert.ok(lines.includes('audio_attack_ms=2.0/30.0'));
  assert.ok(lines.includes('audio_attack_curve=linear'));
  assert.ok(lines.includes('audio_stolen_per_sec=3'));
  assert.ok(lines.includes('audio_steal_release_ms=2.0'));
  assert.ok(lines.includes('audio_lookahead_ms=20.0'));
  assert.ok(lines.includes('audio_sample_rate=44100'));
  assert.ok(lines.includes('audio_base_latency_ms=10.0'));
  assert.ok(lines.includes('audio_output_latency_ms=n/a'));
  assert.ok(lines.includes('audio_clock_step_ms=10.16'));
  assert.ok(lines.includes('audio_clock_step_max_ms=20.30'));
  assert.ok(lines.includes('audio_worklet=off'));
  assert.ok(lines.includes('audio_underruns=3 underrun_ms=12.5 of_ms=60000 avg_latency_ms=42.0'));
  assert.ok(lines.includes('audio_clock=smooth coarse=yes stall=0.70 chunk_ms=56.00 lookahead_used_ms=74.3 lead_ms=31.2'));
  assert.ok(!lines.some((line) => line.startsWith('fps=')));
  assert.ok(lines.includes('audio_max_ball_triggers_per_frame=1'));
  assert.ok(lines.includes('audio_max_particle_triggers_per_frame=7'));
  assert.ok(lines.includes('audio_ball_frequency_hz=440.0'));
  assert.ok(lines.includes('audio_ball_spread=1.23'));
  assert.ok(lines.includes('audio_particle_release_ms=12.3'));
  assert.ok(lines.includes('audio_ball_release_ms=149.0'));
  assert.ok(lines.includes('audio_gain_min=n/a'));
  assert.ok(lines.includes('audio_started_ball_voices=1'));
  assert.ok(lines.includes('audio_stolen_particle_voices=4'));
  assert.ok(lines.includes('audio_energy_min=n/a'));
  assert.ok(lines.includes('audio_possible_clip=true'));
  assert.equal(lines.at(-1), 'silent_voice_cap_full=13');
});

const PERF_SCENE = {
  collisionMode: 'independence-overlapping',
  gravityMode: 'gravity',
  particleCount: 1000,
  particleRadius: 8,
  particleRimWidth: 50,
  particleBrightnessResponse: 10,
  colliderCount: 2006,
  rendererName: 'webgl',
  devicePixelRatio: 1.5,
  resolution: 1.5,
  viewport: { width: 390.4, height: 844 },
};

test('perf debug lines report collecting state before the first window closes', () => {
  const lines = createPerfDebugLines({ ...PERF_SCENE, summary: null });
  assert.deepEqual(lines.slice(0, 4), [
    'dotping_debug',
    'debug_profile=perf',
    'bench=none',
    'perf_status=collecting',
  ]);
  assert.ok(lines.includes('particle_model=Independent overlap'));
  assert.ok(lines.includes('dots=1000'));
  assert.ok(lines.includes('rim_width=50'));
  assert.ok(lines.includes('colliders=2006'));
  assert.ok(lines.includes('viewport=390x844'));
  assert.ok(lines.includes('dpr=1.5 resolution=1.5'));
  assert.ok(!lines.some((line) => line.startsWith('particle_renderer=')));
});

test('the perf overlay names the Rapier length unit only when it is not the default', () => {
  for (const rapierLengthUnit of [undefined, 10]) {
    const lines = createPerfDebugLines({ ...PERF_SCENE, summary: null, rapierLengthUnit });
    assert.ok(!lines.some((line) => line.startsWith('rapier_length_unit=')));
  }
  const lines = createPerfDebugLines({ ...PERF_SCENE, summary: null, rapierLengthUnit: 1 });
  assert.ok(lines.includes('rapier_length_unit=1'));
});

test('the perf overlay shows the dot Rays fill only while dot Rays are on', () => {
  const off = createPerfDebugLines({ ...PERF_SCENE, summary: null, rayFill: null });
  assert.ok(!off.some((line) => line.startsWith('rays=')));
  const on = createPerfDebugLines({
    ...PERF_SCENE,
    summary: null,
    rayFill: { drawing: 'mesh', drawn: 12_340_000, square: 40_120_000 },
  });
  assert.ok(on.includes('rays=mesh fill_mpx=12.3 square_mpx=40.1'));
});

test('the overlay shows the Physical collision entry only while it applies', () => {
  const quiet = createPerfDebugLines({ ...PERF_SCENE, summary: null, physicalEntry: null, restingDots: 0 });
  assert.ok(!quiet.some((line) => line.startsWith('physical_entry=') || line.startsWith('resting_dots=')));
  const busy = createPerfDebugLines({
    ...PERF_SCENE, summary: null, physicalEntry: 'flow-out', restingDots: 41, physicalTargetFps: 60,
  });
  assert.ok(busy.includes('physical_entry=flow-out'));
  assert.ok(busy.includes('physical_time_limit_ms=12.5 target_fps=60'));
  assert.ok(!quiet.some((line) => line.startsWith('physical_time_limit_ms=')));
  assert.ok(!busy.some((line) => line.startsWith('physical_entry_mode=')));
  const legacy = createPerfDebugLines({ ...PERF_SCENE, summary: null, physicalEntryMode: 'held' });
  assert.ok(legacy.includes('physical_entry_mode=held'));
  assert.ok(busy.includes('resting_dots=41'));
});

test('perf debug lines format every phase as avg, p95 and max', () => {
  const stats = { avg: 1.234, p95: 2.5, max: 4 };
  const lines = createPerfDebugLines({
    ...PERF_SCENE,
    summary: {
      windowMs: 2016.7,
      frames: 120,
      fps: 59.5,
      framesOver20Ms: 3,
      framesOver33Ms: 1,
      stepsAvg: 1.0333,
      stepsMax: 3,
      phases: {
        interval: stats,
        tick: stats,
        preStep: stats,
        worldStep: { avg: 9.5, p95: 12.25, max: 20 },
        postStep: stats,
        snapshot: stats,
        build: stats,
        pixiRender: stats,
        audio: stats,
      },
    },
  });
  assert.ok(lines.includes('perf_window_s=2.0'));
  assert.ok(lines.includes('perf_frames=120'));
  assert.ok(lines.includes('fps=59.5'));
  assert.ok(lines.includes('frames_over_33ms=1'));
  assert.ok(lines.includes('steps_per_frame=avg 1.03 max 3'));
  assert.ok(lines.includes('world_step_ms=avg 9.50 p95 12.25 max 20.00'));
  assert.ok(lines.includes('pixi_render_ms=avg 1.23 p95 2.50 max 4.00'));
  assert.ok(!lines.includes('perf_status=collecting'));
});

test('perf debug lines name the bench scene and how long it has run', () => {
  const lines = createPerfDebugLines({
    ...PERF_SCENE,
    summary: null,
    bench: { id: 'B', modified: false, elapsedSeconds: 12.34 },
  });
  assert.ok(lines.includes('bench=B'));
  assert.ok(lines.includes('bench_elapsed_s=12.3'));

  const modified = createPerfDebugLines({
    ...PERF_SCENE,
    summary: null,
    bench: { id: 'C', modified: true, elapsedSeconds: 1 },
  });
  assert.ok(modified.includes('bench=C (modified)'));
});

test('perf history lines carry the window numbers and the ray fill', () => {
  const phases = Object.fromEntries(
    ['interval', 'tick', 'preStep', 'worldStep', 'postStep', 'snapshot', 'build', 'pixiRender', 'audio']
      .map((key, index) => [key, { avg: index + 0.25, p95: 0, max: 0 }]),
  );
  const summary = { windowMs: 2000, frames: 100, fps: 50.94, framesOver20Ms: 0, framesOver33Ms: 0, stepsAvg: 1.184, stepsMax: 2, phases };
  assert.equal(
    perfHistoryLine(12.4, summary, 10000, { drawn: 15_640_000 }),
    't=12 fps=50.9 interval=0.3 tick=1.3 render=7.3 steps=1.18 dots=10000 ray_mpx=15.6',
  );
  assert.equal(perfHistoryLine(12.4, summary, 10000, null), 't=12 fps=50.9 interval=0.3 tick=1.3 render=7.3 steps=1.18 dots=10000');
  assert.ok(PERF_HISTORY_LIMIT >= 300);
});

test('the perf overlay says whether the canvas is multisampled', () => {
  assert.ok(createPerfDebugLines({ ...PERF_SCENE, summary: null, antialias: false }).includes('antialias=off'));
  assert.ok(!createPerfDebugLines({ ...PERF_SCENE, summary: null }).some((line) => line.startsWith('antialias=')));
});

// A frame-loop error on the overlay (the iPad WebAssembly trap, 2026-12-04).

test('a paused frame loop names the error and its innermost frames', () => {
  const error = new Error('boom');
  error.name = 'RuntimeError';
  error.stack = [
    '569@wasm-function[569]',
    '1210@wasm-function[1210]',
    'angvel@https://192.168.0.5:5173/node_modules/.vite/deps/@dimforge_rapier2d-compat.js?v=1a2b:4321:17',
    'spinDebug@https://192.168.0.5:5173/src/app/DotpingApp.ts?t=1733300000:1542:26',
    'updateDebug@https://192.168.0.5:5173/src/app/DotpingApp.ts:1900:5',
  ].join('\n');
  assert.deepEqual(frameLoopErrorLines(error, 12.34), [
    'frame_loop=paused t=12.3s (press Reset)',
    'error=RuntimeError: boom',
    'at=wasm x2 < angvel @dimforge_rapier2d-compat.js:4321:17 < spinDebug DotpingApp.ts:1542:26 < updateDebug DotpingApp.ts:1900:5',
  ]);
});

test('Chromium stacks, anonymous frames, long messages and non-errors', () => {
  const chromium = [
    'Error: x',
    '    at wasm://wasm/00abc:wasm-function[9]:0x1f',
    '    at PixiRenderer.render (http://localhost:5173/src/render/pixiRenderer.ts:88:3)',
    '    at http://localhost:5173/src/app/DotpingApp.ts:560:7',
  ].join('\n');
  assert.deepEqual(stackFrames(chromium), [
    'wasm x1',
    'PixiRenderer.render pixiRenderer.ts:88:3',
    'DotpingApp.ts:560:7',
  ]);
  assert.equal(stackFrames(Array.from({ length: 9 }, (_, i) => `f${i}@a.js:${i}:1`).join('\n')).length, 5);
  assert.deepEqual(stackFrames(undefined), []);
  const long = frameLoopErrorLines(new Error('m'.repeat(300)), 0)[1];
  assert.equal(long, `error=Error: ${'m'.repeat(200)}...`);
  assert.deepEqual(frameLoopErrorLines('plain', 1), ['frame_loop=paused t=1.0s (press Reset)', 'error=string: plain']);
});

test('the error lines go under the build lines; the build line stays second', () => {
  const last = ['dotping_debug', 'build=feat@abc', 'dev_started=x', 'rapier=0.14 secure=yes', 'url=?debug=1', 'fps=60'].join('\n');
  assert.equal(
    withFrameLoopError(last, ['frame_loop=paused', 'error=E']),
    ['dotping_debug', 'build=feat@abc', 'dev_started=x', 'rapier=0.14 secure=yes', 'url=?debug=1', 'frame_loop=paused', 'error=E', 'fps=60'].join('\n'),
  );
  assert.equal(withFrameLoopError('spin lab', ['e']), 'spin lab\ne');
  assert.equal(withFrameLoopError('', ['e']), 'e');
});
