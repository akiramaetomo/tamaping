// `Retrigger` for the spin sound (spec `Proposed: retrigger the spin sound`,
// 2026-12-08): the pluck envelope, its fit at speed, the worklet's copy of
// it, the sliders, the overlay text, the voice's graph and the presets.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ATTACK_SLIDER_MAX,
  ATTACK_STEPS_MS,
  PEGS_SLIDER_MAX,
  RELEASE_STEPS_MS,
  RELEASE_SLIDER_MAX,
  RETRIGGER_CEILING,
  RETRIGGER_PROCESSOR,
  RetriggerEnvelope,
  attackFromSlider,
  formatMs,
  pegsFromSlider,
  releaseFromSlider,
  retriggerRate,
  retriggerText,
  retriggerWorkletSource,
  sliderFromAttack,
  sliderFromPegs,
  sliderFromRelease,
} from '../.test-build/audio/spinRetrigger.js';
import { SpinVoice, spinSoundTuning } from '../.test-build/audio/spinSound.js';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { normalizePresetSettings, presetFromSettings } from '../.test-build/sim/presets.js';
import { labChoiceFromUrl } from '../.test-build/spinLab/labSettings.js';

const SAMPLE_RATE = 48000;
const BLOCK = 128;
const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected}`);

// Runs an envelope for `seconds` in blocks; returns every sample.
function run(envelope, seconds, on, rate, attack, release) {
  const out = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  const block = new Float32Array(BLOCK);
  for (let start = 0; start < out.length; start += BLOCK) {
    envelope.process(block, on, rate, attack, release);
    out.set(block.subarray(0, Math.min(BLOCK, out.length - start)), start);
  }
  return out;
}

// The starts of the plucks: where the envelope turns from falling to rising.
function pluckStarts(samples) {
  const starts = [];
  for (let i = 1; i < samples.length; i += 1) {
    const rising = samples[i] > samples[i - 1];
    const wasRising = i > 1 && samples[i - 1] > samples[i - 2];
    if (rising && !wasRising) {
      starts.push(i);
    }
  }
  return starts;
}

test('the pluck rate is pegs x turns per second, either way round, held at the ceiling', () => {
  near(retriggerRate(2 * Math.PI, 4), 4, 1e-12, 'one turn a second');
  assert.equal(retriggerRate(-2 * Math.PI, 4), retriggerRate(2 * Math.PI, 4));
  assert.equal(retriggerRate(0, 60), 0);
  // 1000 rpm, 60 pegs: 1000 Hz asked for, held at 200.
  assert.equal(retriggerRate((100 * Math.PI) / 3, 60), RETRIGGER_CEILING);
  assert.equal(RETRIGGER_CEILING, 200);
});

test('a pluck that fits keeps its times; one that does not is shortened in shape, attack at least 1 ms', () => {
  assert.deepEqual(RetriggerEnvelope.fit(0.005, 0.3, 2), { attack: 0.005, release: 0.3, scale: 1 });
  assert.deepEqual(RetriggerEnvelope.fit(0.005, 0.3, 0), { attack: 0.005, release: 0.3, scale: 1 });
  // 10 plucks a second: 100 ms between them; 5 + 300 ms shortened by 100/305.
  const fast = RetriggerEnvelope.fit(0.005, 0.3, 10);
  near(fast.attack + fast.release, 0.1, 1e-12, 'fills the period');
  near(fast.attack / fast.release, 0.005 / 0.3, 1e-12, 'same shape');
  // Both ends: the longest pluck at the ceiling still has a 1 ms attack.
  const top = RetriggerEnvelope.fit(0.2, 2, 1000);
  assert.ok(top.attack >= 0.001);
  near(top.attack + top.release, 1 / RETRIGGER_CEILING, 1e-12, 'held at the ceiling');
  // The floor holds `Attack`: `Release` takes the rest of the period.
  near(top.release, 1 / RETRIGGER_CEILING - 0.001, 1e-12, 'release fills the rest');
  const sharp = RetriggerEnvelope.fit(0.001, 0.01, 200);
  assert.equal(sharp.attack, 0.001);
  near(sharp.release, 0.004, 1e-12, 'sharp');
});

test('off, the envelope is 1 (the voice as before); it glides there without a jump', () => {
  const envelope = new RetriggerEnvelope(SAMPLE_RATE);
  assert.ok(run(envelope, 0.05, 0, 10, 0.005, 0.3).every((value) => value === 1));
  // Plucking, then off: no step larger than the glide's.
  run(envelope, 0.5, 1, 2, 0.005, 0.05);
  assert.ok(envelope.level < 0.5, 'fallen between plucks');
  const off = run(envelope, 0.02, 0, 2, 0.005, 0.05);
  const step = 1 / (RetriggerEnvelope.OFF_GLIDE * SAMPLE_RATE);
  for (let i = 1; i < off.length; i += 1) {
    assert.ok(off[i] - off[i - 1] <= step + 1e-6, `glide at ${i}`);
  }
  assert.equal(off.at(-1), 1);
});

test('the first peg after rest plucks at once, then the plucks come at the rate', () => {
  const envelope = new RetriggerEnvelope(SAMPLE_RATE);
  // On but still: armed and falling.
  run(envelope, 0.6, 1, 0, 0.005, 0.1);
  assert.ok(envelope.level < 0.001, 'silent at rest');
  const samples = run(envelope, 1, 1, 4, 0.005, 0.1);
  const starts = pluckStarts(samples);
  assert.equal(starts[0], 1, 'at once');
  assert.equal(starts.length, 4, 'four plucks in a second at 4 Hz');
  near(starts[1] - starts[0], SAMPLE_RATE / 4, BLOCK, 'spacing');
});

test('Attack rises to 1 in its time; Release falls to -60 dB in its time', () => {
  const envelope = new RetriggerEnvelope(SAMPLE_RATE);
  run(envelope, 0.6, 1, 0, 0.005, 0.1);
  const samples = run(envelope, 0.45, 1, 2, 0.02, 0.3);
  const peak = samples.indexOf(1);
  near(peak / SAMPLE_RATE, 0.02, 2 / SAMPLE_RATE, 'attack time');
  const after = samples[peak + Math.round(0.3 * SAMPLE_RATE)];
  near(after, 0.001, 0.0002, '-60 dB after Release');
});

test('a pluck starts from where the envelope is: no jump, at any rate', () => {
  const envelope = new RetriggerEnvelope(SAMPLE_RATE);
  for (const rate of [0.1, 5, 50, 200]) {
    const samples = run(envelope, 0.3, 1, rate, 0.001, 2);
    const rise = 1 / (0.001 * SAMPLE_RATE);
    for (let i = 1; i < samples.length; i += 1) {
      assert.ok(samples[i] - samples[i - 1] <= rise + 1e-6, `rate ${rate} sample ${i}`);
    }
  }
});

test('both ends of every knob: the envelope stays between 0 and 1; slow plucks fall, fast ones run together', () => {
  for (const pegs of [1, 60]) {
    for (const attackMs of [1, 200]) {
      for (const releaseMs of [10, 2000]) {
        for (const spin of [0.5, 2, 20, (100 * Math.PI) / 3]) {
          const envelope = new RetriggerEnvelope(SAMPLE_RATE);
          const rate = retriggerRate(spin, pegs);
          const samples = run(envelope, 0.5, 1, rate, attackMs / 1000, releaseMs / 1000);
          const label = `pegs ${pegs} A ${attackMs} R ${releaseMs} spin ${spin.toFixed(1)}`;
          assert.ok(samples.every((value) => Number.isFinite(value) && value >= 0 && value <= 1), label);
        }
      }
    }
  }
  // Slow, short pluck: near silence between plucks.
  const slow = run(new RetriggerEnvelope(SAMPLE_RATE), 1, 1, 2, 0.001, 0.01);
  assert.ok(Math.min(...slow.subarray(SAMPLE_RATE * 0.25, SAMPLE_RATE * 0.45)) < 1e-6, 'falls away');
  // At the ceiling the plucks are a fast, rhythmic tone: every period has
  // a peak at 1 and a fall to -60 dB.
  const fast = run(new RetriggerEnvelope(SAMPLE_RATE), 0.1, 1, 200, 0.005, 0.3);
  const tail = fast.subarray(SAMPLE_RATE * 0.05);
  near(Math.max(...tail), 1, 1e-6, 'peak');
  assert.ok(Math.min(...tail) < 0.01, 'falls each period');
});

test('the worklet runs the same envelope as the tests', () => {
  let registered = null;
  class AudioWorkletProcessor {
    constructor() {
      this.port = { onmessage: null };
    }
  }
  const scope = new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', retriggerWorkletSource());
  scope(AudioWorkletProcessor, (name, processor) => { registered = { name, processor }; }, SAMPLE_RATE);
  assert.equal(registered.name, RETRIGGER_PROCESSOR);
  const names = registered.processor.parameterDescriptors.map((param) => param.name);
  assert.deepEqual(names, ['on', 'rate', 'attack', 'release']);
  const processor = new registered.processor();
  const direct = new RetriggerEnvelope(SAMPLE_RATE);
  const params = { on: [1], rate: [30], attack: [0.004], release: [0.05] };
  for (let block = 0; block < 50; block += 1) {
    const out = new Float32Array(BLOCK);
    const expected = new Float32Array(BLOCK);
    assert.equal(processor.process([], [[out]], params), true);
    direct.process(expected, 1, 30, 0.004, 0.05);
    assert.deepEqual(out, expected, `block ${block}`);
  }
  processor.port.onmessage({ data: 'end' });
  assert.equal(processor.process([], [[new Float32Array(BLOCK)]], params), false, 'ends on `end`');
});

test('the sliders: log scales over the agreed ranges, the defaults on a step', () => {
  assert.equal(pegsFromSlider(0), 1);
  assert.equal(pegsFromSlider(PEGS_SLIDER_MAX), 60);
  assert.equal(attackFromSlider(0), 1);
  assert.equal(attackFromSlider(ATTACK_SLIDER_MAX), 200);
  assert.equal(releaseFromSlider(0), 10);
  assert.equal(releaseFromSlider(RELEASE_SLIDER_MAX), 2000);
  assert.equal(pegsFromSlider(sliderFromPegs(4)), 4);
  assert.equal(attackFromSlider(sliderFromAttack(5)), 5);
  assert.equal(releaseFromSlider(sliderFromRelease(300)), 300);
  for (let step = 0; step <= PEGS_SLIDER_MAX; step += 1) {
    assert.ok(Number.isInteger(pegsFromSlider(step)));
  }
  // Every whole number of pegs up to 24 can be reached.
  const reached = new Set(Array.from({ length: PEGS_SLIDER_MAX + 1 }, (_, step) => pegsFromSlider(step)));
  for (let pegs = 1; pegs <= 24; pegs += 1) {
    assert.ok(reached.has(pegs), `pegs ${pegs}`);
  }
  assert.deepEqual(ATTACK_STEPS_MS.slice(0, 9), [1, 1.5, 2, 3, 4, 5, 6, 8, 10]);
  assert.deepEqual(ATTACK_STEPS_MS.slice(-3), [100, 150, 200]);
  assert.deepEqual(RELEASE_STEPS_MS.slice(-4), [800, 1000, 1500, 2000]);
  // A stored time off the table: the thumb at the nearest step.
  assert.equal(attackFromSlider(sliderFromAttack(5.4)), 5);
  assert.equal(attackFromSlider(sliderFromAttack(7)), 8);
  assert.deepEqual([formatMs(1), formatMs(1.3), formatMs(5), formatMs(300), formatMs(2000)],
    ['1 ms', '1.3 ms', '5 ms', '300 ms', '2000 ms']);
});

test('the overlay says off, the plucks and their fit, or why it cannot pluck', () => {
  const tuning = { retrigger: true, pegs: 4, attackMs: 5, releaseMs: 300 };
  assert.equal(retriggerText({ ...tuning, retrigger: false }, 20, 'ready'), 'retrig=off');
  assert.equal(retriggerText(tuning, Math.PI, 'ready'), 'retrig=4 A=5ms R=300ms rate=2.0Hz');
  // 4 plucks a second: 250 ms between them, the 305 ms pluck shortened.
  assert.equal(retriggerText(tuning, 2 * Math.PI, 'ready'), 'retrig=4 A=5ms R=300ms rate=4.0Hz fit=0.82');
  assert.equal(retriggerText(tuning, 20 * Math.PI, 'ready'), 'retrig=4 A=5ms R=300ms rate=40Hz fit=0.08');
  assert.equal(retriggerText(tuning, 20, 'loading'), 'retrig=loading');
  assert.equal(retriggerText(tuning, 20, 'unavailable'), 'retrig=unavailable');
});

// The voice's graph, with a small fake context (as `voiceVolume.test.mjs`).
class FakeParam {
  constructor(value) {
    this.value = value;
    this.targets = [];
  }
  setTargetAtTime(value) {
    this.targets.push(value);
    this.value = value;
  }
  setValueAtTime(value) {
    this.value = value;
  }
}

class FakeNode {
  constructor(kind, context) {
    this.kind = kind;
    this.outputs = [];
    context.nodes.push(this);
  }
  connect(node) {
    this.outputs.push(node);
    return node;
  }
  disconnect() {}
  addEventListener() {}
}

class FakeContext {
  constructor() {
    this.nodes = [];
    this.currentTime = 1;
    this.destination = new FakeNode('destination', this);
  }
  createOscillator() {
    const node = new FakeNode('oscillator', this);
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
}

function withWorkletNode(callback) {
  const previous = globalThis.AudioWorkletNode;
  globalThis.AudioWorkletNode = class extends FakeNode {
    constructor(context, name) {
      super('worklet', context);
      this.name = name;
      this.parameters = new Map(['on', 'rate', 'attack', 'release'].map((key) => [key, new FakeParam(0)]));
      this.port = { postMessage() {} };
    }
  };
  try {
    callback();
  } finally {
    globalThis.AudioWorkletNode = previous;
  }
}

test('with the worklet, both oscillators pass through one gain whose gain is the envelope', () => {
  withWorkletNode(() => {
    const context = new FakeContext();
    const voice = new SpinVoice(context, context.destination, false, true);
    const [plucker] = context.nodes.filter((node) => node.kind === 'worklet');
    assert.equal(plucker.name, RETRIGGER_PROCESSOR);
    const gains = context.nodes.filter((node) => node.kind === 'gain');
    const pluckGain = gains.find((gain) => gain.outputs[0] === context.destination);
    assert.equal(pluckGain.gain.value, 0, 'the envelope alone sets it');
    assert.equal(plucker.outputs[0], pluckGain.gain);
    assert.ok(gains.filter((gain) => gain !== pluckGain).every((gain) => gain.outputs[0] === pluckGain));
    const tuning = spinSoundTuning({
      ...DEFAULT_SETTINGS, audioSpinRetrigger: true, audioSpinPegs: 6, audioSpinAttackMs: 2, audioSpinReleaseMs: 500,
    });
    voice.update(2 * Math.PI, tuning, 0);
    const value = (name) => plucker.parameters.get(name).value;
    assert.deepEqual([value('on'), value('attack'), value('release')], [1, 0.002, 0.5]);
    near(value('rate'), 6, 1e-12, 'six plucks a second');
    // Silent below the floor: the rate falls to 0, so the next pluck is armed.
    voice.update(0.1, tuning, 0);
    assert.equal(value('rate'), 0);
    voice.update(2 * Math.PI, { ...tuning, retrigger: false }, 0);
    assert.equal(value('on'), 0);
  });
});

test('presets store Retrigger; old presets load it off; odd values are held in range', () => {
  const old = normalizePresetSettings({});
  assert.deepEqual(
    [old.audioSpinRetrigger, old.audioSpinPegs, old.audioSpinAttackMs, old.audioSpinReleaseMs], [false, 4, 5, 300]);
  const saved = presetFromSettings({
    ...DEFAULT_SETTINGS, audioSpinRetrigger: true, audioSpinPegs: 12, audioSpinAttackMs: 30, audioSpinReleaseMs: 1500,
  });
  const loaded = normalizePresetSettings(saved);
  assert.deepEqual(
    [loaded.audioSpinRetrigger, loaded.audioSpinPegs, loaded.audioSpinAttackMs, loaded.audioSpinReleaseMs],
    [true, 12, 30, 1500]);
  const odd = normalizePresetSettings({
    audioSpinRetrigger: 'yes', audioSpinPegs: 3.6, audioSpinAttackMs: 0.2, audioSpinReleaseMs: 9000,
  });
  assert.deepEqual(
    [odd.audioSpinRetrigger, odd.audioSpinPegs, odd.audioSpinAttackMs, odd.audioSpinReleaseMs], [false, 4, 1, 2000]);
});

test('Spin Lab starts with Retrigger off; the URL sets it and holds numbers in range', () => {
  const start = labChoiceFromUrl('').spinSound;
  assert.equal(start.retrigger, false);
  const set = labChoiceFromUrl('?retrig=on&pegs=12&attack=0.5&release=50').spinSound;
  assert.deepEqual([set.retrigger, set.pegs, set.attackMs, set.releaseMs], [true, 12, 1, 50]);
  const odd = labChoiceFromUrl('?retrig=maybe&pegs=999&release=1').spinSound;
  assert.deepEqual([odd.retrigger, odd.pegs, odd.releaseMs], [false, 60, 10]);
});
