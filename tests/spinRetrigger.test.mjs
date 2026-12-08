// `Retrigger` for the spin sound (spec `Proposed: retrigger the spin sound`,
// 2026-12-08, and `Proposed: pegs fixed on the Ball`, 2026-12-09): the pluck
// envelope, its fit at speed, the pegs on the Ball, the worklet's copy of
// it, the sliders, the overlay text, the voice's graph and the presets.
// Tests of the envelope's shape run it in `rate` mode (`false`), where the
// plucks come from the rate alone.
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
  pluckModeFromParams,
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
  const envelope = new RetriggerEnvelope(SAMPLE_RATE, false);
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

test('rate mode (0.5.0): the first peg after rest plucks at once, then the plucks come at the rate', () => {
  const envelope = new RetriggerEnvelope(SAMPLE_RATE, false);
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
  const envelope = new RetriggerEnvelope(SAMPLE_RATE, false);
  run(envelope, 0.6, 1, 0, 0.005, 0.1);
  const samples = run(envelope, 0.45, 1, 2, 0.02, 0.3);
  const peak = samples.indexOf(1);
  near(peak / SAMPLE_RATE, 0.02, 2 / SAMPLE_RATE, 'attack time');
  const after = samples[peak + Math.round(0.3 * SAMPLE_RATE)];
  near(after, 0.001, 0.0002, '-60 dB after Release');
});

test('a pluck starts from where the envelope is: no jump, at any rate', () => {
  const envelope = new RetriggerEnvelope(SAMPLE_RATE, false);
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
          const envelope = new RetriggerEnvelope(SAMPLE_RATE, false);
          const rate = retriggerRate(spin, pegs);
          const samples = run(envelope, 0.5, 1, rate, attackMs / 1000, releaseMs / 1000);
          const label = `pegs ${pegs} A ${attackMs} R ${releaseMs} spin ${spin.toFixed(1)}`;
          assert.ok(samples.every((value) => Number.isFinite(value) && value >= 0 && value <= 1), label);
          // The pegs, at the same ends: one-way and a scratch.
          for (const angleAt of [(t) => spin * t, (t) => spin * 0.1 * Math.sin(2 * Math.PI * 2 * t)]) {
            const pegged = turn(new RetriggerEnvelope(SAMPLE_RATE), 0.5, pegs, angleAt, attackMs / 1000, releaseMs / 1000);
            assert.ok(pegged.every((value) => Number.isFinite(value) && value >= 0 && value <= 1), `peg ${label}`);
          }
        }
      }
    }
  }
  // Slow, short pluck: near silence between plucks.
  const slow = run(new RetriggerEnvelope(SAMPLE_RATE, false), 1, 1, 2, 0.001, 0.01);
  assert.ok(Math.min(...slow.subarray(SAMPLE_RATE * 0.25, SAMPLE_RATE * 0.45)) < 1e-6, 'falls away');
  // At the ceiling the plucks are a fast, rhythmic tone: every period has
  // a peak at 1 and a fall to -60 dB.
  const fast = run(new RetriggerEnvelope(SAMPLE_RATE, false), 0.1, 1, 200, 0.005, 0.3);
  const tail = fast.subarray(SAMPLE_RATE * 0.05);
  near(Math.max(...tail), 1, 1e-6, 'peak');
  assert.ok(Math.min(...tail) < 0.01, 'falls each period');
});

// Feeds an envelope as the frame loop does: each frame (60 a second) the
// Ball's angle `angleAt(t)` and the pegs' passing rate from its speed, then
// that frame's samples. Returns every sample.
function turn(envelope, seconds, pegs, angleAt, attack = 0.005, release = 0.05) {
  const frame = 1 / 60;
  const out = new Float32Array(Math.round(seconds * SAMPLE_RATE));
  let done = 0;
  for (let t = 0; done < out.length; t += frame) {
    const spin = (angleAt(t + frame) - angleAt(t)) / frame;
    envelope.moveTo(angleAt(t), pegs, frame);
    const end = Math.min(Math.round((t + frame) * SAMPLE_RATE), out.length);
    while (done < end) {
      const block = new Float32Array(Math.min(BLOCK, end - done));
      envelope.process(block, 1, retriggerRate(spin, pegs), attack, release);
      out.set(block, done);
      done += block.length;
    }
  }
  return out;
}

test('pegs on the Ball: a one-way turn plucks once per peg, either way round', () => {
  for (const pegs of [1, 4, 60]) {
    for (const direction of [1, -1]) {
      // From the middle of a gap, half a turn a second, one turn in all:
      // `pegs` pegs pass the pick.
      const start = Math.PI / pegs;
      const samples = turn(new RetriggerEnvelope(SAMPLE_RATE), 2.5, pegs,
        (t) => start + direction * Math.PI * Math.min(t, 2),
        0.001, pegs === 60 ? 0.01 : 0.05);
      assert.equal(pluckStarts(samples).length, pegs, `pegs ${pegs} direction ${direction}`);
    }
  }
});

test('pegs on the Ball: a scratch across a peg plucks every crossing; one inside a gap plucks nothing', () => {
  const quarter = Math.PI / 2;
  // 4 pegs: a peg line every quarter turn. Back and forth twice a second,
  // 0.3 rad each way, for 2 s: 8 crossings.
  const across = turn(new RetriggerEnvelope(SAMPLE_RATE), 2, 4,
    (t) => quarter + 0.3 * Math.cos(2 * Math.PI * 2 * t));
  assert.equal(pluckStarts(across).length, 8, 'across a peg');
  // The same scratch between two peg lines.
  const inGap = turn(new RetriggerEnvelope(SAMPLE_RATE), 2, 4,
    (t) => quarter / 2 + 0.3 * Math.cos(2 * Math.PI * 2 * t));
  assert.equal(pluckStarts(inGap).length, 0, 'inside a gap');
  // Both ends: 60 pegs (a line every 6 degrees) and 1 peg.
  const fine = turn(new RetriggerEnvelope(SAMPLE_RATE), 2, 60,
    (t) => (2 * Math.PI / 60) * 10 + 0.05 * Math.cos(2 * Math.PI * 2 * t), 0.001, 0.01);
  assert.equal(pluckStarts(fine).length, 8, '60 pegs, across one');
  const single = turn(new RetriggerEnvelope(SAMPLE_RATE), 2, 1, (t) => 3 + 2 * Math.cos(2 * Math.PI * 2 * t));
  assert.equal(pluckStarts(single).length, 0, '1 peg, the scratch never reaches it');
});

test('pegs on the Ball: a peg resting at the pick does not chatter; the first angle plucks nothing', () => {
  const line = Math.PI / 2;
  // Trembling 0.004 rad round a peg line: inside the dead band.
  const trembling = turn(new RetriggerEnvelope(SAMPLE_RATE), 1, 4,
    (t) => line + 0.004 * Math.sin(2 * Math.PI * 30 * t));
  assert.equal(pluckStarts(trembling).length, 0, 'trembling');
  assert.ok(RetriggerEnvelope.DEAD_BAND > 0.004 && RetriggerEnvelope.DEAD_BAND <= 0.02);
  // Still, then a start: the first pluck waits for the first peg.
  const envelope = new RetriggerEnvelope(SAMPLE_RATE);
  const start = turn(envelope, 1, 4, (t) => 0.2 + (t < 0.5 ? 0 : 2 * Math.PI * (t - 0.5)));
  const starts = pluckStarts(start);
  // The first line ahead is a quarter turn at 0.2 rad: (pi/2 - 0.2) / 2 pi s after the start.
  near(starts[0] / SAMPLE_RATE, 0.5 + (Math.PI / 2 - 0.2) / (2 * Math.PI), 1 / 60 + 0.002, 'first peg');
});

test('pegs on the Ball: at the ceiling the train runs free; below it the pegs take over', () => {
  // 60 pegs at 1000 rpm: the pegs would pass at 1000 Hz; held at 200.
  const spin = (100 * Math.PI) / 3;
  const envelope = new RetriggerEnvelope(SAMPLE_RATE);
  const fast = turn(envelope, 0.5, 60, (t) => spin * t, 0.001, 0.01);
  near(pluckStarts(fast).length, 100, 2, '200 a second');
  // Then a scratch inside a gap: no plucks.
  const gap = turn(envelope, 1, 60, () => 0.5 * (2 * Math.PI / 60) + spin * 0.5, 0.001, 0.01);
  assert.equal(pluckStarts(gap.subarray(SAMPLE_RATE * 0.05)).length, 0, 'still after the free run');
});

test('pegs on the Ball: off, the Ball is still followed, so turning on plucks nothing stale', () => {
  const envelope = new RetriggerEnvelope(SAMPLE_RATE);
  envelope.moveTo(0.1, 4, 0);
  const off = new Float32Array(BLOCK);
  // Off while the Ball turns past three pegs.
  for (let block = 1; block <= 40; block += 1) {
    envelope.moveTo(0.1 + block * 0.12, 4, BLOCK / SAMPLE_RATE);
    envelope.process(off, 0, 0, 0.005, 0.05);
  }
  assert.equal(envelope.gap, Math.floor(((0.1 + 40 * 0.12) * 4) / (2 * Math.PI)));
  const on = new Float32Array(BLOCK);
  envelope.process(on, 1, 0, 0.005, 0.05);
  assert.equal(pluckStarts(on).length, 0);
});

test('`?pluck=rate` keeps 0.5.0\'s plucks; anything else is the pegs', () => {
  assert.equal(pluckModeFromParams(new URLSearchParams('?pluck=rate')), 'rate');
  assert.equal(pluckModeFromParams(new URLSearchParams('?pluck=peg')), 'peg');
  assert.equal(pluckModeFromParams(new URLSearchParams('')), 'peg');
  assert.equal(pluckModeFromParams(new URLSearchParams('?pluck=x')), 'peg');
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
  const params = { on: [1], rate: [30], attack: [0.004], release: [0.05] };
  for (const [options, byPegs] of [[undefined, true], [{ processorOptions: { pluck: 'peg' } }, true],
    [{ processorOptions: { pluck: 'rate' } }, false]]) {
    const processor = new registered.processor(options);
    const direct = new RetriggerEnvelope(SAMPLE_RATE, byPegs);
    let plucks = 0;
    for (let block = 0; block < 50; block += 1) {
      // The Ball turns 7.5 pegs a second (30 Hz at 4 pegs), sent each block.
      const angle = (block * BLOCK / SAMPLE_RATE) * 2 * Math.PI * 7.5 + 0.1;
      processor.port.onmessage({ data: { angle, pegs: 4, frame: BLOCK / SAMPLE_RATE } });
      direct.moveTo(angle, 4, BLOCK / SAMPLE_RATE);
      const out = new Float32Array(BLOCK);
      const expected = new Float32Array(BLOCK);
      assert.equal(processor.process([], [[out]], params), true);
      direct.process(expected, 1, 30, 0.004, 0.05);
      assert.deepEqual(out, expected, `block ${block}`);
      plucks += pluckStarts(expected).length;
    }
    assert.ok(plucks > 0, `plucks ${options?.processorOptions?.pluck}`);
  }
  const processor = new registered.processor();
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
  assert.equal(retriggerText(tuning, Math.PI, 'ready'), 'retrig=4 A=5ms R=300ms rate=2.0Hz pluck=peg');
  // 4 plucks a second: 250 ms between them, the 305 ms pluck shortened.
  assert.equal(retriggerText(tuning, 2 * Math.PI, 'ready'), 'retrig=4 A=5ms R=300ms rate=4.0Hz fit=0.82 pluck=peg');
  assert.equal(retriggerText(tuning, 20 * Math.PI, 'ready', 'rate'),
    'retrig=4 A=5ms R=300ms rate=40Hz fit=0.08 pluck=rate');
  assert.equal(retriggerText({ ...tuning, retrigger: false }, 20, 'ready', 'rate'), 'retrig=off');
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
    constructor(context, name, options) {
      super('worklet', context);
      this.name = name;
      this.parameters = new Map(['on', 'rate', 'attack', 'release'].map((key) => [key, new FakeParam(0)]));
      this.messages = [];
      this.options = options;
      this.port = { postMessage: (message) => this.messages.push(message) };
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
    assert.deepEqual(plucker.options.processorOptions, { pluck: 'peg' });
    assert.equal(plucker.messages.length, 3, 'the angle every update');
    assert.ok(plucker.messages.every((message) => message.pegs === 6));
  });
});

test('the voice sends the Ball\'s angle unwrapped, even at more than half a turn a frame', () => {
  withWorkletNode(() => {
    const context = new FakeContext();
    const voice = new SpinVoice(context, context.destination, false, true, 'rate');
    const [plucker] = context.nodes.filter((node) => node.kind === 'worklet');
    assert.deepEqual(plucker.options.processorOptions, { pluck: 'rate' });
    const tuning = spinSoundTuning({ ...DEFAULT_SETTINGS, audioSpinRetrigger: true });
    const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
    const realNow = performance.now;
    let now = 1000;
    performance.now = () => now;
    try {
      for (const spin of [250, -250, 3, -3]) {
        plucker.messages.length = 0;
        let angle = 0.3;
        for (let frame = 0; frame < 30; frame += 1) {
          voice.update(spin, tuning, 0, wrap(angle));
          angle += spin / 60;
          now += 1000 / 60;
        }
        const sent = plucker.messages.map((message) => message.angle);
        const steps = sent.slice(1).map((value, i) => value - sent[i]);
        for (const step of steps.slice(1)) {
          near(step, spin / 60, 1e-9, `spin ${spin}`);
        }
      }
    } finally {
      performance.now = realNow;
    }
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
