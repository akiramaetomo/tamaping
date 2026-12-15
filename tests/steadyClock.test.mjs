import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_AUDIO_CLOCK_MODE,
  MIN_CLOCK_FRAMES,
  SMOOTH_MARGIN_SECONDS,
  SteadyAudioClock,
  audioClockModeFromParams,
} from '../.test-build/audio/steadyClock.js';

const LOOKAHEAD = 0.02;
const QUANTUM = 128 / 48000;

// `currentTime` as the page sees it on an output that renders in whole
// chunks of `chunk` seconds.
const chunked = (chunk) => (seconds) => Math.floor(seconds / chunk) * chunk;

// The user's phone over Bluetooth (2026-12-14): a large advance, and for a
// few ms after it the clock still one quantum short, so the page sees
// advances of `chunk - quantum` and then `quantum`.
const chunkedWithTail = (chunk, tailSeconds = 0.006) => (seconds) => {
  const base = Math.floor(seconds / chunk) * chunk;
  return seconds - base < tailSeconds && base > 0 ? base - QUANTUM : base;
};

// Runs display frames at `rate` per second and returns each frame's reading.
function run(clock, clockAt, frames, { rate = 60, startFrame = 0 } = {}) {
  const readings = [];
  for (let frame = startFrame; frame < startFrame + frames; frame += 1) {
    const nowMs = (frame * 1000) / rate;
    const contextTime = clockAt(nowMs / 1000);
    clock.observe(contextTime, nowMs);
    readings.push({ nowMs, contextTime, ...clock.read(contextTime, LOOKAHEAD) });
  }
  return readings;
}

const repeatedAnchors = (readings) => readings
  .filter((reading, index) => index > 0 && Math.abs(reading.anchor - readings[index - 1].anchor) < 0.001)
  .length;

test('the switch reads ?aclock=legacy and defaults to smooth', () => {
  assert.equal(DEFAULT_AUDIO_CLOCK_MODE, 'smooth');
  assert.equal(new SteadyAudioClock().mode, 'smooth');
  assert.equal(audioClockModeFromParams(new URLSearchParams('aclock=legacy')), 'legacy');
  assert.equal(audioClockModeFromParams(new URLSearchParams('aclock=LEGACY ')), 'legacy');
  assert.equal(audioClockModeFromParams(new URLSearchParams('aclock=steady')), 'smooth');
  assert.equal(audioClockModeFromParams(new URLSearchParams('aclock=smooth')), 'smooth');
  assert.equal(audioClockModeFromParams(new URLSearchParams('')), 'smooth');
  assert.equal(audioClockModeFromParams(new URLSearchParams('aclock=other')), 'smooth');
});

// --- `smooth` (the default) ---

const SMOOTH_USED = LOOKAHEAD + SMOOTH_MARGIN_SECONDS;

// Runs frames against an audio clock given as a function of the page's time
// (seconds) and returns each frame's reading with the context time.
function runAt(clock, contextAt, fromMs, toMs, rate = 60) {
  const readings = [];
  for (let nowMs = fromMs; nowMs < toMs; nowMs += 1000 / rate) {
    const contextTime = contextAt(nowMs / 1000);
    clock.observe(contextTime, nowMs);
    readings.push({ nowMs, contextTime, ...clock.read(contextTime, LOOKAHEAD) });
  }
  return readings;
}

const gapsOf = (readings) => readings.slice(1).map((reading, index) => reading.anchor - readings[index].anchor);
const cvOf = (values) => {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance) / mean;
};

// Never behind the plain anchor, never more than one clock advance ahead.
function assertWithinBounds(clock, readings, label) {
  for (const reading of readings) {
    assert.ok(reading.carried >= -1e-12, `${label}: behind currentTime`);
    assert.ok(reading.anchor >= reading.contextTime + SMOOTH_USED - 1e-12, label);
    assert.ok(reading.lookahead === SMOOTH_USED, label);
  }
  assert.ok(readings.at(-1).carried <= clock.maxStep + 1e-9, `${label}: lead ${readings.at(-1).carried}`);
}

for (const [name, chunk] of [
  ['448 samples at 44.1 kHz (a PC)', 448 / 44100],
  ['512 samples at 48 kHz', 512 / 48000],
  ['one quantum', QUANTUM],
  ['56 ms (the phone over Bluetooth)', 0.056],
  ['100 ms', 0.1],
]) {
  for (const rate of [60, 120]) {
    test(`smooth, ${name} at ${rate} fps: anchors one frame apart, within bounds`, () => {
      const clock = new SteadyAudioClock('smooth');
      runAt(clock, chunked(chunk), 0, 2000, rate);
      const readings = runAt(clock, chunked(chunk), 2000, 6000, rate);
      assertWithinBounds(clock, readings, name);
      const gaps = gapsOf(readings);
      assert.ok(gaps.every((gap) => gap > 0), `${name}: an anchor did not move on`);
      const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
      assert.ok(Math.abs(mean - 1 / rate) < 0.0005, `${name}: mean gap ${mean}`);
      assert.ok(cvOf(gaps) < 0.1, `${name}: gap CV ${cvOf(gaps)}`);
      for (const reading of readings) {
        assert.ok(reading.carried <= chunk + 1e-9, `${name}: lead ${reading.carried}`);
      }
    });
  }
}

test('smooth, 64 ms chunks with a one-quantum tail (the phone): even anchors', () => {
  const clock = new SteadyAudioClock('smooth');
  run(clock, chunkedWithTail(0.064), 120);
  const readings = run(clock, chunkedWithTail(0.064), 240, { startFrame: 120 });
  assert.equal(repeatedAnchors(readings), 0);
  assert.ok(cvOf(gapsOf(readings)) < 0.1, `gap CV ${cvOf(gapsOf(readings))}`);
  assertWithinBounds(clock, readings, 'tail');
});

test('smooth restarts on currentTime after a hidden page', () => {
  const clock = new SteadyAudioClock('smooth');
  const contextAt = chunked(0.056);
  runAt(clock, contextAt, 0, 2000);
  // No frames for 5 s; the audio runs on.
  const [first] = runAt(clock, contextAt, 7000, 7001);
  assert.equal(first.carried, 0);
  assert.equal(first.anchor, first.contextTime + SMOOTH_USED);
});

test('smooth leaves no lasting delay after an output stall or a suspended context', () => {
  for (const [name, stallSeconds] of [['a 150 ms glitch', 0.15], ['a 3 s suspension', 3]]) {
    const clock = new SteadyAudioClock('smooth');
    // A PC clock in 10 ms chunks that stands still from 2 s for `stallSeconds`.
    // Seen once a frame, it advances 10 or 20 ms: the lead stays below 20 ms.
    const audioAt = (seconds) => (seconds < 2 ? seconds : seconds < 2 + stallSeconds ? 2 : seconds - stallSeconds);
    const contextAt = (seconds) => Math.floor(audioAt(seconds) / 0.01) * 0.01;
    const readings = runAt(clock, contextAt, 0, (4 + stallSeconds) * 1000);
    for (const reading of readings) {
      assert.ok(reading.carried <= 0.02 + 1e-9, `${name}: lead ${reading.carried}`);
    }
  }
});

test('smooth stays within bounds when the audio clock runs 0.05% slow or fast', () => {
  for (const ratio of [0.9995, 1.0005]) {
    const clock = new SteadyAudioClock('smooth');
    const contextAt = (seconds) => Math.floor((seconds * ratio) / 0.01) * 0.01;
    const readings = runAt(clock, contextAt, 0, 60000);
    assertWithinBounds(clock, readings, `ratio ${ratio}`);
    assert.ok(Math.max(...readings.map((reading) => reading.carried)) <= 0.02 + 1e-9);
  }
});

test('legacy keeps the plain anchor exactly on fine outputs, at 60 and 120 frames per second', () => {
  // 448 samples at 44.1 kHz (a Windows PC), 512 at 48 kHz, one quantum.
  for (const chunk of [448 / 44100, 512 / 48000, QUANTUM]) {
    for (const rate of [60, 120]) {
      const clock = new SteadyAudioClock('legacy');
      for (const reading of run(clock, chunked(chunk), 600, { rate })) {
        assert.equal(reading.coarse, false, `chunk ${chunk} at ${rate} fps`);
        assert.equal(reading.anchor, reading.contextTime + LOOKAHEAD);
        assert.equal(reading.carried, 0);
      }
    }
  }
});

test('nothing is called coarse before enough frames', () => {
  const clock = new SteadyAudioClock();
  const readings = run(clock, chunked(0.056), MIN_CLOCK_FRAMES - 1);
  assert.ok(readings.every((reading) => !reading.coarse));
});

for (const [name, clockAt] of [
  ['whole 56 ms chunks', chunked(0.056)],
  ['64 ms chunks with a one-quantum tail (the phone)', chunkedWithTail(0.064)],
]) {
  test(`${name}: shown as coarse; legacy gives frames inside one chunk the same anchor (the fault it keeps)`, () => {
    const clock = new SteadyAudioClock('legacy');
    run(clock, clockAt, 120);
    const readings = run(clock, clockAt, 240, { startFrame: 120 });
    assert.ok(readings.every((reading) => reading.coarse));
    assert.ok(repeatedAnchors(readings) > 100, `${repeatedAnchors(readings)} repeats`);
  });
}

test('the chunk is weighted by time, so one-quantum advances do not hide it', () => {
  const clock = new SteadyAudioClock();
  run(clock, chunkedWithTail(0.064), 240);
  assert.ok(clock.chunk >= 0.064 - QUANTUM - 1e-9 && clock.chunk <= 0.064 + 1e-9, `chunk ${clock.chunk}`);
  assert.ok(clock.stallShare > 0.5, `stall ${clock.stallShare}`);
});
