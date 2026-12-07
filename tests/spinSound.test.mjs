import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SPIN_SOUND_TUNING,
  PITCH_RATIO_SLIDER_MAX,
  SPIN_SOUND_CEILING,
  SPIN_SOUND_FLOOR,
  SPIN_SOUND_FULL,
  SPIN_SOUND_MARKS,
  MARKS_SLIDER_MAX,
  formatPitchRatio,
  marksFromSlider,
  sliderFromMarks,
  spinSoundChoiceForMarks,
  pitchRatioFromSlider,
  sliderFromPitchRatio,
  spinSoundGains,
  spinSoundLine,
  spinSoundLoudness,
  spinSoundPitch,
  choiceForMarksMove,
  marksForChoice,
  spinSoundDebugLines,
  spinSoundTuning,
} from '../.test-build/audio/spinSound.js';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { normalizePresetSettings, presetFromSettings } from '../.test-build/sim/presets.js';

// The spin sound (spec `Pitch by marks per turn`).

const near = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`);

test('pitch is marks per second, either way round, held at the ceiling', () => {
  // The spec's table: whirr (N 120) at 31 rad/s is about 592 Hz.
  near(spinSoundPitch(31, SPIN_SOUND_MARKS.whirr), 592, 1, 'whirr 31');
  near(spinSoundPitch(10, SPIN_SOUND_MARKS.hum), 95.5, 0.5, 'hum 10');
  assert.equal(spinSoundPitch(-20, 120), spinSoundPitch(20, 120));
  // A full turn per second makes N marks per second.
  near(spinSoundPitch(2 * Math.PI, 60), 60, 1e-9, 'one turn per second');
  assert.equal(spinSoundPitch(80, SPIN_SOUND_MARKS.whistle), SPIN_SOUND_CEILING);
  assert.equal(SPIN_SOUND_CEILING, 4000);
  // 1000 rpm with whirr stays under the ceiling.
  near(spinSoundPitch((1000 * 2 * Math.PI) / 60, SPIN_SOUND_MARKS.whirr), 2000, 1e-9, 'whirr 1000 rpm');
  assert.deepEqual(SPIN_SOUND_MARKS, { hum: 60, whirr: 120, whistle: 360 });
});

test('silent at and below the floor, level from the full spin up, rising between', () => {
  assert.equal(spinSoundLoudness(0), 0);
  assert.equal(spinSoundLoudness(SPIN_SOUND_FLOOR), 0);
  assert.equal(spinSoundLoudness(-SPIN_SOUND_FULL), 1);
  assert.equal(spinSoundLoudness(100), 1);
  let last = 0;
  for (let spin = 0.6; spin < SPIN_SOUND_FULL; spin += 0.5) {
    const loudness = spinSoundLoudness(spin);
    assert.ok(loudness > last, `rises at ${spin}`);
    last = loudness;
  }
  // Slow spins stay audible: at 2 rad/s well above a straight line.
  assert.ok(spinSoundLoudness(2) > 0.25);
});

test('Mix moves the balance and never the total', () => {
  for (const mix of [0, 0.25, 0.5, 1, 2, -1]) {
    const { gain1, gain2 } = spinSoundGains(0.02, mix);
    near(gain1 + gain2, 0.02, 1e-12, `total at mix ${mix}`);
  }
  assert.deepEqual(spinSoundGains(0.02, 0), { gain1: 0.02, gain2: 0 });
  const half = spinSoundGains(0.03, 0.5);
  near(half.gain2 / half.gain1, 0.5, 1e-12, 'ratio of the gains');
});

test('the pitch ratio slider is logarithmic, stops on the just intervals and names them', () => {
  assert.equal(pitchRatioFromSlider(0), 0.25);
  assert.equal(pitchRatioFromSlider(PITCH_RATIO_SLIDER_MAX), 4);
  assert.equal(pitchRatioFromSlider(sliderFromPitchRatio(1.25)), 1.25);
  assert.equal(pitchRatioFromSlider(sliderFromPitchRatio(1.2)), 1.2);
  assert.equal(pitchRatioFromSlider(sliderFromPitchRatio(1.5)), 1.5);
  assert.equal(pitchRatioFromSlider(sliderFromPitchRatio(1)), 1);
  // Between detents the plain value.
  const between = pitchRatioFromSlider(sliderFromPitchRatio(2.8));
  near(between, 2.8, 0.03, 'between');
  assert.equal(formatPitchRatio(1.25), '1.25 · major 3rd');
  assert.equal(formatPitchRatio(0.5), '0.500 · octave below');
  assert.equal(formatPitchRatio(1.37), '1.37');
  // The default: C and E, half the loudness, sawtooth and square.
  assert.deepEqual(
    { ...DEFAULT_SPIN_SOUND_TUNING, choice: undefined },
    { choice: undefined, marks: 120, wave1: 'sawtooth', wave2: 'square', ratio: 1.25, mix: 0.5, volume: 1,
      retrigger: false, pegs: 4, attackMs: 5, releaseMs: 300 },
  );
});

test('the N slider runs 1 to 720 in whole marks, stops on the named choices and names them', () => {
  assert.equal(marksFromSlider(0), 1);
  assert.equal(marksFromSlider(MARKS_SLIDER_MAX), 720);
  for (const marks of [60, 120, 360]) {
    assert.equal(marksFromSlider(sliderFromMarks(marks)), marks, `detent ${marks}`);
    assert.equal(marksFromSlider(sliderFromMarks(marks) + 1), marks, `near ${marks}`);
  }
  assert.ok(Number.isInteger(marksFromSlider(123)));
  assert.equal(spinSoundChoiceForMarks(60), 'hum');
  assert.equal(spinSoundChoiceForMarks(360), 'whistle');
  assert.equal(spinSoundChoiceForMarks(7), 'custom');
});

test('the overlay line says the choice, N, the pitch and the tone', () => {
  const tuning = { ...DEFAULT_SPIN_SOUND_TUNING, choice: 'whirr', marks: 120 };
  assert.equal(spinSoundLine(tuning, 31),
    'spin_sound=whirr N=120 f=592Hz wave=sawtooth+square ratio=1.250 mix=0.50 retrig=off');
  assert.equal(spinSoundLine(tuning, 0.2),
    'spin_sound=whirr N=120 f=0Hz wave=sawtooth+square ratio=1.250 mix=0.50 retrig=off');
  assert.equal(spinSoundLine({ ...tuning, choice: 'off' }, 31), 'spin_sound=off');
});

// The main app (spec `Proposed: the spin sound in the main app`).

// Spec `Proposed: new defaults for the spin sound` (2026-12-05).
// And `Proposed: the spin sound on by default, and tidier motor rows`.
test('the main app starts with the soft Hum on (Sine + Sine) at +6 dB', () => {
  const tuning = spinSoundTuning(DEFAULT_SETTINGS);
  assert.deepEqual({ ...tuning, volume: undefined }, {
    choice: 'hum', marks: SPIN_SOUND_MARKS.hum, wave1: 'sine', wave2: 'sine', ratio: 1.25, mix: 0.5, volume: undefined,
    retrigger: false, pegs: 4, attackMs: 5, releaseMs: 300,
  });
  near(tuning.volume, 10 ** (6 / 20), 1e-12, '+6 dB');
  assert.deepEqual(spinSoundDebugLines({ ...tuning, choice: 'off' }, 30, 0, null), []);
  // `Spin Lab` keeps its own start, where the ticks were found.
  assert.deepEqual([DEFAULT_SPIN_SOUND_TUNING.marks, DEFAULT_SPIN_SOUND_TUNING.wave1, DEFAULT_SPIN_SOUND_TUNING.wave2],
    [120, 'sawtooth', 'square']);
});

test('a named choice brings its Marks; Off and Custom keep them; a Marks move names the choice', () => {
  assert.equal(marksForChoice('hum', 200), 60);
  assert.equal(marksForChoice('whistle', 7), 360);
  assert.equal(marksForChoice('off', 200), 200);
  assert.equal(marksForChoice('custom', 200), 200);
  assert.equal(choiceForMarksMove('off', 60), 'off');
  assert.equal(choiceForMarksMove('whirr', 60), 'hum');
  assert.equal(choiceForMarksMove('hum', 61), 'custom');
  assert.equal(choiceForMarksMove('custom', 120), 'whirr');
});

test('presets store the spin sound; old ones load the default Hum, on; values are held', () => {
  const missing = normalizePresetSettings({});
  assert.equal(missing.audioSpinSound, 'hum');
  assert.equal(missing.audioSpinMarks, 60);
  assert.equal(missing.audioSpinWave1, 'sine');
  assert.equal(missing.audioSpinWave2, 'sine');
  assert.equal(missing.audioSpinRatio, 1.25);
  assert.equal(missing.audioSpinMix, 0.5);
  const odd = normalizePresetSettings({
    audioSpinSound: 'loud', audioSpinMarks: 5000, audioSpinWave1: 'noise', audioSpinWave2: 'sine',
    audioSpinRatio: 0.01, audioSpinMix: 3,
  });
  assert.equal(odd.audioSpinSound, 'hum', 'unknown keeps the default');
  assert.equal(odd.audioSpinMarks, 720);
  assert.equal(odd.audioSpinWave1, 'sine');
  assert.equal(odd.audioSpinWave2, 'sine');
  assert.equal(odd.audioSpinRatio, 0.25);
  assert.equal(odd.audioSpinMix, 1);
  assert.equal(normalizePresetSettings({ audioSpinMarks: 33.6 }).audioSpinMarks, 34);
  const saved = presetFromSettings({
    ...DEFAULT_SETTINGS, audioSpinSound: 'custom', audioSpinMarks: 7, audioSpinWave1: 'triangle',
    audioSpinRatio: 1.5, audioSpinMix: 0.2,
  });
  const loaded = normalizePresetSettings(saved);
  assert.equal(loaded.audioSpinSound, 'custom');
  assert.equal(loaded.audioSpinMarks, 7);
  assert.equal(loaded.audioSpinWave1, 'triangle');
  assert.equal(loaded.audioSpinRatio, 1.5);
  assert.equal(loaded.audioSpinMix, 0.2);
});

test('the main overlay shows the spin sound, its level and in stereo its pan, only while it is on', () => {
  const tuning = spinSoundTuning({
    ...DEFAULT_SETTINGS, audioSpinSound: 'whirr', audioSpinMarks: 120, audioSpinWave1: 'sawtooth', audioSpinWave2: 'square',
  });
  assert.deepEqual(spinSoundDebugLines(tuning, 31, 0.0156, null), [
    'spin_sound=whirr N=120 f=592Hz wave=sawtooth+square ratio=1.250 mix=0.50 retrig=off level=0.016',
  ]);
  assert.deepEqual(spinSoundDebugLines(tuning, 31, 0.0156, -0.42), [
    'spin_sound=whirr N=120 f=592Hz wave=sawtooth+square ratio=1.250 mix=0.50 retrig=off level=0.016 pan=-0.42',
  ]);
  assert.ok(spinSoundDebugLines(tuning, 31, 0.0156, -0.001)[0].endsWith(' pan=0.00'), 'no -0.00');
});
