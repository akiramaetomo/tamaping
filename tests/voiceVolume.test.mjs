// `Volume` for each voice and the spin sound in stereo (spec `Proposed: a
// Volume for each voice`, `Proposed: the spin sound in stereo`, 2026-12-05).
// The Web Audio graph is checked with a small fake AudioContext: which nodes
// are made, what they are connected to and what their params are asked for.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  VOLUME_SLIDER_MAX,
  formatVolume,
  normalizeVolume,
  sliderFromVolume,
  volumeDb,
  volumeFromSlider,
} from '../.test-build/sim/voiceVolume.js';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { normalizePresetSettings, presetFromSettings } from '../.test-build/sim/presets.js';
import { SPIN_SOUND_LEVEL, SpinVoice, spinSoundTuning } from '../.test-build/audio/spinSound.js';
import { STEREO_WIDTH, speakerGains } from '../.test-build/audio/stereoOutput.js';
import { AudioEngine } from '../.test-build/audio/audioEngine.js';

const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected}`);

class FakeParam {
  constructor(value) {
    this.value = value;
    this.targets = [];
  }
  setTargetAtTime(value, time, constant) {
    this.targets.push({ value, time, constant });
    this.value = value;
  }
  setValueAtTime(value) {
    this.value = value;
  }
  linearRampToValueAtTime(value) {
    this.value = value;
  }
  exponentialRampToValueAtTime(value) {
    if (!(value > 0)) {
      throw new RangeError('exponential ramp to a value <= 0');
    }
    this.value = value;
  }
}

class FakeNode {
  constructor(kind, context) {
    this.kind = kind;
    this.context = context;
    this.outputs = [];
    context.nodes.push(this);
  }
  connect(node) {
    this.outputs.push(node);
    return node;
  }
  disconnect() {
    this.outputs = [];
  }
  addEventListener() {}
}

class FakeContext {
  constructor() {
    this.nodes = [];
    this.currentTime = 1;
    this.state = 'running';
    this.sampleRate = 48000;
    this.destination = new FakeNode('destination', this);
  }
  createOscillator() {
    const node = new FakeNode('oscillator', this);
    node.type = 'sine';
    node.frequency = new FakeParam(440);
    node.start = () => {};
    node.stop = () => {};
    return node;
  }
  createGain() {
    const node = new FakeNode('gain', this);
    node.gain = new FakeParam(1);
    return node;
  }
  createStereoPanner() {
    const node = new FakeNode('panner', this);
    node.pan = new FakeParam(0);
    return node;
  }
  createBiquadFilter() {
    const node = new FakeNode('filter', this);
    node.frequency = new FakeParam(350);
    node.Q = new FakeParam(1);
    return node;
  }
  resume() {
    return Promise.resolve();
  }
}

// At 0 dB, so the levels below are the base level.
const onTuning = (patch = {}) => spinSoundTuning({
  ...DEFAULT_SETTINGS, audioSpinSound: 'hum', audioSpinVolume: 1, ...patch,
});

// The Volume scale.

test('Volume runs Off, then -20 dB to +12 dB in whole decibels, with 0 dB the old loudness', () => {
  assert.equal(VOLUME_SLIDER_MAX, 33);
  assert.equal(volumeFromSlider(0), 0);
  near(volumeFromSlider(1), 0.1, 1e-12, '-20 dB');
  assert.equal(volumeFromSlider(21), 1);
  near(volumeFromSlider(VOLUME_SLIDER_MAX), 10 ** (12 / 20), 1e-12, '+12 dB');
  for (let step = 0; step <= VOLUME_SLIDER_MAX; step += 1) {
    assert.equal(sliderFromVolume(volumeFromSlider(step)), step, `step ${step}`);
  }
  assert.equal(sliderFromVolume(1), 21);
  assert.deepEqual(
    [0, 1, volumeFromSlider(27), volumeFromSlider(9), volumeFromSlider(1), volumeFromSlider(33)].map(formatVolume),
    ['Off', '0 dB', '+6 dB', '-12 dB', '-20 dB', '+12 dB'],
  );
  assert.equal(volumeDb(0), null);
  assert.equal(volumeDb(Number.NaN), null);
});

test('presets store Volume per voice; old presets load the defaults; odd values land on the grid', () => {
  const missing = normalizePresetSettings({});
  assert.deepEqual(
    [missing.audioBallVolume, missing.audioParticleVolume, formatVolume(missing.audioSpinVolume)], [1, 1, '+6 dB']);
  const saved = presetFromSettings({
    ...DEFAULT_SETTINGS, audioBallVolume: 0, audioParticleVolume: volumeFromSlider(27), audioSpinVolume: 0.1,
  });
  const loaded = normalizePresetSettings(saved);
  assert.equal(loaded.audioBallVolume, 0);
  assert.equal(formatVolume(loaded.audioParticleVolume), '+6 dB');
  near(loaded.audioSpinVolume, 0.1, 1e-12, 'spin');
  const odd = normalizePresetSettings({ audioBallVolume: 99, audioParticleVolume: -3, audioSpinVolume: 1.1 });
  assert.equal(formatVolume(odd.audioBallVolume), '+12 dB');
  assert.equal(odd.audioParticleVolume, 0, 'below the range is held at Off');
  assert.equal(formatVolume(odd.audioSpinVolume), '+1 dB');
  assert.equal(normalizeVolume(0.03), volumeFromSlider(1), 'below -20 dB is held at -20 dB');
});

// The spin voice.

test('the spin voice in mono has no panner and goes straight out, as before', () => {
  const context = new FakeContext();
  const voice = new SpinVoice(context, context.destination, false);
  voice.update(30, onTuning(), 0.9);
  assert.equal(context.nodes.filter((node) => node.kind === 'panner').length, 0);
  const gains = context.nodes.filter((node) => node.kind === 'gain');
  assert.ok(gains.every((gain) => gain.outputs[0] === context.destination));
  assert.equal(voice.pan, null);
  near(voice.level, SPIN_SOUND_LEVEL, 1e-12, 'full level at 30 rad/s');
});

test('the spin voice in stereo goes through one panner placed by the Ball, then glides', () => {
  const context = new FakeContext();
  const voice = new SpinVoice(context, context.destination, true);
  const [panner] = context.nodes.filter((node) => node.kind === 'panner');
  assert.ok(panner, 'a panner');
  const gains = context.nodes.filter((node) => node.kind === 'gain');
  assert.ok(gains.every((gain) => gain.outputs[0] === panner), 'both oscillators through it');
  assert.equal(panner.outputs[0], context.destination);
  // The first frame puts it in place at once.
  voice.update(30, onTuning(), -1);
  assert.equal(panner.pan.value, -STEREO_WIDTH);
  assert.equal(panner.pan.targets.length, 0);
  // Later frames glide, as the pitch does.
  voice.update(30, onTuning(), 0.5);
  assert.deepEqual(panner.pan.targets.at(-1), { value: 0.5 * STEREO_WIDTH, time: 1, constant: 0.03 });
  near(voice.pan, 0.4, 1e-12, 'pan');
});

test('Volume scales the spin voice alone; Off is silent', () => {
  const context = new FakeContext();
  const voice = new SpinVoice(context, context.destination, false);
  voice.update(30, onTuning({ audioSpinVolume: volumeFromSlider(27) }), 0);
  near(voice.level, SPIN_SOUND_LEVEL * 10 ** (6 / 20), 1e-12, '+6 dB');
  voice.update(30, onTuning({ audioSpinVolume: 0 }), 0);
  assert.equal(voice.level, 0);
});

// The engine.

function engineWith(output) {
  const previous = globalThis.AudioContext;
  globalThis.AudioContext = FakeContext;
  try {
    const engine = new AudioEngine();
    engine.setOutput(output);
    engine.unlock();
    return engine;
  } finally {
    globalThis.AudioContext = previous;
  }
}

test('the engine remakes the spin voice when Output changes, and counts its share per speaker', () => {
  const engine = engineWith('stereo');
  engine.playSpin(30, onTuning(), 1);
  near(engine.spinPan, STEREO_WIDTH, 1e-12, 'right');
  const right = speakerGains('stereo', 1);
  near(engine.getDiagnostics().activeGainUpperBound, SPIN_SOUND_LEVEL * Math.max(right.left, right.right), 1e-12,
    'the louder speaker carries its share');
  engine.setOutput('mono');
  engine.playSpin(30, onTuning(), 1);
  assert.equal(engine.spinPan, null, 'mono: no panner');
  near(engine.getDiagnostics().activeGainUpperBound, SPIN_SOUND_LEVEL, 1e-12, 'mono: full on both');
});

test('Volume scales each impact family alone; Off starts no voice of that family', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { setTimeout: () => 0, clearTimeout: () => {} };
  try {
    const impacts = [
      { kind: 'ball-wall', energy: 1800, pan: 0 },
      { kind: 'particle-wall', energy: 1800, pan: 0 },
    ];
    const run = (ball, particle) => {
      const engine = engineWith('mono');
      engine.setTuning({ ...DEFAULT_SETTINGS, audioBallVolume: ball, audioParticleVolume: particle });
      engine.playImpacts(impacts);
      return engine.getDiagnostics();
    };
    const plain = run(1, 1);
    assert.equal(plain.lastStartedBallVoices, 1);
    assert.equal(plain.lastStartedParticleVoices, 1);
    near(plain.lastGainMax, 0.05, 1e-12, 'the loudest impact at 0 dB');
    const louder = run(volumeFromSlider(27), 1);
    near(louder.lastGainMax, 0.05 * 10 ** (6 / 20), 1e-12, 'Ball +6 dB');
    near(louder.lastGainMin, 0.05, 1e-12, 'Particle unchanged');
    const ballOff = run(0, 1);
    assert.equal(ballOff.lastStartedBallVoices, 0);
    assert.equal(ballOff.lastStartedParticleVoices, 1, 'the particle voice still starts');
  } finally {
    globalThis.window = previousWindow;
  }
});
