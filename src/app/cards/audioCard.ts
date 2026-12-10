import type { AudioOutput } from '../../audio/stereoOutput';
import { normalizeAudioOutput } from '../../audio/stereoOutput';
import {
  MARKS_SLIDER_MAX,
  MIX_SLIDER_MAX,
  PITCH_RATIO_SLIDER_MAX,
  choiceForMarksMove,
  formatPitchRatio,
  marksForChoice,
  marksFromSlider,
  pitchRatioFromSlider,
  sliderFromMarks,
  sliderFromPitchRatio,
} from '../../audio/spinSound';
import {
  ATTACK_SLIDER_MAX,
  PEGS_SLIDER_MAX,
  RELEASE_SLIDER_MAX,
  attackFromSlider,
  formatMs,
  formatPegs,
  pegsFromSlider,
  releaseFromSlider,
  sliderFromAttack,
  sliderFromPegs,
  sliderFromRelease,
} from '../../audio/spinRetrigger';
import type { AudioSpinSound, AudioWaveform, DotpingSettings } from '../../sim/settings';
import { VOLUME_SLIDER_MAX, formatVolume, sliderFromVolume, volumeFromSlider } from '../../sim/voiceVolume';
import type { ControlDefinition } from '../controlRegistry';
import { rangeSetting, selectSetting, toggleSetting } from '../settingControls';
import {
  AUDIO_UI_MAX,
  audioDurationFromSlider,
  audioFrequencyFromSlider,
  audioSpreadFromSlider,
  formatAudioDuration,
  formatAudioFrequency,
  formatAudioSpread,
  sliderFromAudioDuration,
  sliderFromAudioFrequency,
  sliderFromAudioSpread,
} from '../settingScales';
import type { CardContext } from './cardContext';

type AudioPanelId = 'ball' | 'particle' | 'spin';

export type AudioCardDeps = {
  // `Sound` on or off; the app also tells the audio engine.
  setSoundEnabled(enabled: boolean): void;
  // `Output`: a listening preference of this device, not a setting.
  audioOutput(): AudioOutput;
  setAudioOutput(output: AudioOutput): void;
};

export type AudioCard = {
  rows: HTMLElement[];
  // `Sound` sits in the card heading, next to the pin.
  sound: HTMLElement;
  // Shows the voice panel picked by the Ball / Particle / Spin tabs.
  sync(): void;
};

const AUDIO_PANELS: ReadonlyArray<[AudioPanelId, string]> = [
  ['ball', 'Ball'],
  ['particle', 'Particle'],
  ['spin', 'Spin'],
];

// The Audio card: `Output`, the Ball / Particle / Spin tabs and one voice
// panel per tab: the impact voices (Wave, Pitch, Spread, Attack, Release) and the
// Ball's spin sound (spec `Proposed: the spin sound in the main app`).
// `Sound` goes in the heading.
export function buildAudioCard(ctx: CardContext, deps: AudioCardDeps): AudioCard {
  const el = (definition: ControlDefinition) => ctx.define(definition);
  let activePanel: AudioPanelId = 'ball';

  const audioTabs = document.createElement('div');
  audioTabs.className = 'hud__audio-tabs';
  const tabs = new Map<AudioPanelId, { tab: HTMLButtonElement; panel: HTMLElement }>();

  const sync = () => {
    for (const [id, { tab, panel }] of tabs) {
      panel.hidden = id !== activePanel;
      tab.setAttribute('aria-pressed', `${id === activePanel}`);
    }
  };

  for (const [id, label] of AUDIO_PANELS) {
    const tab = document.createElement('button');
    tab.className = 'hud__button hud__audio-tab';
    tab.type = 'button';
    tab.textContent = label;
    tab.dataset.audioPanel = id;
    tab.addEventListener('click', () => {
      activePanel = id;
      sync();
    });
    audioTabs.append(tab);
    const panel = document.createElement('div');
    panel.className = 'hud__audio-panel';
    panel.dataset.audioPanel = id;
    panel.append(...(id === 'spin' ? spinSoundControls(ctx) : voiceControls(ctx, id)));
    tabs.set(id, { tab, panel });
  }
  sync();

  const sound = el(toggleSetting({
    id: 'audio.sound',
    card: 'audio',
    label: 'Sound',
    panelLabel: 'Sound',
    read: () => ctx.settings().soundEnabled,
    onChange: (checked) => {
      ctx.update({ soundEnabled: checked }, false, false);
      deps.setSoundEnabled(checked);
    },
  }));

  // A listening preference of this device: not in presets or the working
  // state (spec `Proposed Stereo Impact Sound`).
  const audioOutput = el(selectSetting<AudioOutput>({
    id: 'audio.output',
    card: 'audio',
    label: 'Output',
    panelLabel: 'Output',
    title: 'Stereo places each hit left or right by where it happened (this device only)',
    options: [
      ['mono', 'Mono'],
      ['stereo', 'Stereo'],
    ],
    read: () => deps.audioOutput(),
    onChange: (value) => deps.setAudioOutput(normalizeAudioOutput(value)),
  }));

  return {
    rows: [audioOutput, audioTabs, ...[...tabs.values()].map(({ panel }) => panel)],
    sound,
    sync,
  };
}

const WAVE_OPTIONS: Array<[AudioWaveform, string]> = [
  ['sine', 'Sine'],
  ['triangle', 'Triangle'],
  ['sawtooth', 'Sawtooth'],
  ['square', 'Square'],
];

const SPIN_SOUND_OPTIONS: Array<[AudioSpinSound, string]> = [
  ['off', 'Off'],
  ['hum', 'Hum'],
  ['whirr', 'Whirr'],
  ['whistle', 'Whistle'],
  ['custom', 'Custom'],
];

// The Ball's spin sound, the rows of `Spin Lab`'s `Spin sound` and `Tone`:
// the choice, `Marks` (N, marks per turn), the two waves, `Pitch ratio` and
// `Mix`. Each changes only this sound. The tone rows grey out while it is
// off; the heading's `Sound` silences it with every other voice.
function spinSoundControls(ctx: CardContext) {
  const on = () => ctx.settings().audioSpinSound !== 'off';
  const update = (patch: Partial<DotpingSettings>) => ctx.update(patch, false);
  const wave = (key: 'audioSpinWave1' | 'audioSpinWave2', id: string, label: string) => ctx.define(
    selectSetting<AudioWaveform>({
      id: `audio.spin.${id}`,
      card: 'audio',
      label,
      panelLabel: `Spin ${label.toLowerCase()}`,
      options: WAVE_OPTIONS,
      read: () => ctx.settings()[key],
      onChange: (value) => update({ [key]: value as AudioWaveform }),
      enabled: on,
    }),
  );
  return [
    ctx.define(selectSetting<AudioSpinSound>({
      id: 'audio.spin.sound',
      card: 'audio',
      label: 'Spin sound',
      panelLabel: 'Spin sound',
      title: 'The Ball hums while it spins: pitch = Marks x turns per second',
      options: SPIN_SOUND_OPTIONS,
      read: () => ctx.settings().audioSpinSound,
      onChange: (value) => {
        const choice = value as AudioSpinSound;
        update({ audioSpinSound: choice, audioSpinMarks: marksForChoice(choice, ctx.settings().audioSpinMarks) });
      },
    })),
    ctx.define(rangeSetting({
      id: 'audio.spin.marks',
      card: 'audio',
      label: 'Marks',
      panelLabel: 'Spin marks',
      min: 0,
      max: MARKS_SLIDER_MAX,
      step: 1,
      slider: () => sliderFromMarks(ctx.settings().audioSpinMarks),
      format: () => `${ctx.settings().audioSpinMarks} /turn`,
      valueWidth: SPIN_VALUE_WIDTH,
      onInput: (value) => {
        const marks = marksFromSlider(value);
        update({ audioSpinMarks: marks, audioSpinSound: choiceForMarksMove(ctx.settings().audioSpinSound, marks) });
      },
      enabled: on,
    })),
    wavePair(wave('audioSpinWave1', 'wave1', 'Wave 1'), wave('audioSpinWave2', 'wave2', 'Wave 2')),
    ctx.define(rangeSetting({
      id: 'audio.spin.ratio',
      card: 'audio',
      label: 'Pitch ratio',
      panelLabel: 'Spin pitch ratio',
      min: 0,
      max: PITCH_RATIO_SLIDER_MAX,
      step: 1,
      slider: () => sliderFromPitchRatio(ctx.settings().audioSpinRatio),
      format: () => formatPitchRatio(ctx.settings().audioSpinRatio),
      valueWidth: SPIN_VALUE_WIDTH,
      onInput: (value) => update({ audioSpinRatio: pitchRatioFromSlider(value) }),
      enabled: on,
    })),
    ctx.define(rangeSetting({
      id: 'audio.spin.mix',
      card: 'audio',
      label: 'Mix',
      panelLabel: 'Spin mix',
      min: 0,
      max: MIX_SLIDER_MAX,
      step: 1,
      slider: () => Math.round(ctx.settings().audioSpinMix * MIX_SLIDER_MAX),
      format: () => ctx.settings().audioSpinMix.toFixed(2),
      valueWidth: SPIN_VALUE_WIDTH,
      onInput: (value) => update({ audioSpinMix: value / MIX_SLIDER_MAX }),
      enabled: on,
    })),
    ...retriggerControls(ctx, on),
    volumeControl(ctx, 'spin', 'audioSpinVolume', SPIN_VALUE_WIDTH, on),
  ];
}

// `Retrigger`: the spin voice plucked `Pegs` times per turn, each pluck
// rising in `Attack` and dying away in `Release` (spec `Proposed: retrigger
// the spin sound`). The three rows grey out while it is off, keeping their
// values; each changes only the plucks.
function retriggerControls(ctx: CardContext, soundOn: () => boolean) {
  const update = (patch: Partial<DotpingSettings>) => ctx.update(patch, false);
  const plucking = () => soundOn() && ctx.settings().audioSpinRetrigger;
  const slider = (
    id: string,
    label: string,
    max: number,
    slider: () => number,
    format: () => string,
    onInput: (value: number) => void,
  ) => ctx.define(rangeSetting({
    id: `audio.spin.${id}`,
    card: 'audio',
    label,
    panelLabel: `Spin ${label.toLowerCase()}`,
    min: 0,
    max,
    step: 1,
    slider,
    format,
    valueWidth: SPIN_VALUE_WIDTH,
    onInput,
    enabled: plucking,
  }));
  return [
    ctx.define(toggleSetting({
      id: 'audio.spin.retrigger',
      card: 'audio',
      label: 'Retrigger',
      panelLabel: 'Spin retrigger',
      read: () => ctx.settings().audioSpinRetrigger,
      onChange: (value) => update({ audioSpinRetrigger: value }),
      enabled: soundOn,
    })),
    slider('pegs', 'Pegs', PEGS_SLIDER_MAX,
      () => sliderFromPegs(ctx.settings().audioSpinPegs),
      () => formatPegs(ctx.settings().audioSpinPegs),
      (value) => update({ audioSpinPegs: pegsFromSlider(value) })),
    slider('attack', 'Attack', ATTACK_SLIDER_MAX,
      () => sliderFromAttack(ctx.settings().audioSpinAttackMs),
      () => formatMs(ctx.settings().audioSpinAttackMs),
      (value) => update({ audioSpinAttackMs: attackFromSlider(value) })),
    slider('release', 'Release', RELEASE_SLIDER_MAX,
      () => sliderFromRelease(ctx.settings().audioSpinReleaseMs),
      () => formatMs(ctx.settings().audioSpinReleaseMs),
      (value) => update({ audioSpinReleaseMs: releaseFromSlider(value) })),
  ];
}

// `Volume`, the last row of each tab: a gain on that voice alone, in whole
// decibels, `Off` at the left end, 0 dB the loudness before the control
// (spec `Proposed: a Volume for each voice`).
function volumeControl(
  ctx: CardContext,
  voice: AudioPanelId,
  key: 'audioBallVolume' | 'audioParticleVolume' | 'audioSpinVolume',
  valueWidth: string,
  enabled?: () => boolean,
) {
  const prefix = { ball: 'Ball', particle: 'Particle', spin: 'Spin' }[voice];
  return ctx.define(rangeSetting({
    id: `audio.${voice}.volume`,
    card: 'audio',
    label: 'Volume',
    panelLabel: `${prefix} volume`,
    min: 0,
    max: VOLUME_SLIDER_MAX,
    step: 1,
    slider: () => sliderFromVolume(ctx.settings()[key]),
    format: () => formatVolume(ctx.settings()[key]),
    valueWidth,
    onInput: (value) => ctx.update({ [key]: volumeFromSlider(value) } as Partial<DotpingSettings>, false),
    ...(enabled ? { enabled } : {}),
  }));
}

// The spin tab's value column fits its longest text, `0.50 · octave below`,
// on one line; Marks, Pitch ratio and Mix share it so their sliders line up.
const SPIN_VALUE_WIDTH = '9.4em';

// `Wave 1` and `Wave 2` side by side on one row, to save height.
function wavePair(first: HTMLElement, second: HTMLElement) {
  const pair = document.createElement('div');
  pair.className = 'hud__pair';
  pair.append(first, second);
  return pair;
}

// `1000ms` is wider than a phone's usual value column; Pitch, Spread and
// Attack, Release share the wider one so their sliders line up.
const VOICE_VALUE_WIDTH = '3.6em';

function voiceControls(ctx: CardContext, voice: Exclude<AudioPanelId, 'spin'>) {
  const isBall = voice === 'ball';
  const prefix = isBall ? 'Ball' : 'Particle';
  const keys = isBall
    ? {
        waveform: 'audioBallWaveform',
        frequency: 'audioBallFrequencyHz',
        spread: 'audioBallFrequencySpread',
        attack: 'audioBallAttackMs',
        release: 'audioBallReleaseMs',
        volume: 'audioBallVolume',
      } as const
    : {
        waveform: 'audioParticleWaveform',
        frequency: 'audioParticleFrequencyHz',
        spread: 'audioParticleFrequencySpread',
        attack: 'audioParticleAttackMs',
        release: 'audioParticleReleaseMs',
        volume: 'audioParticleVolume',
      } as const;

  return [
    ctx.define(selectSetting<AudioWaveform>({
      id: `audio.${voice}.wave`,
      card: 'audio',
      label: 'Wave',
      panelLabel: `${prefix} wave`,
      options: WAVE_OPTIONS,
      read: () => ctx.settings()[keys.waveform],
      onChange: (value) => ctx.update(
        { [keys.waveform]: value as AudioWaveform } as Partial<DotpingSettings>,
        false,
      ),
    })),
    ctx.define(rangeSetting({
      id: `audio.${voice}.pitch`,
      card: 'audio',
      label: 'Pitch',
      panelLabel: `${prefix} pitch`,
      min: 0,
      max: AUDIO_UI_MAX,
      step: 1,
      slider: () => sliderFromAudioFrequency(ctx.settings()[keys.frequency]),
      format: () => formatAudioFrequency(ctx.settings()[keys.frequency]),
      valueWidth: VOICE_VALUE_WIDTH,
      onInput: (value) => ctx.update({
        [keys.frequency]: audioFrequencyFromSlider(value),
      } as Partial<DotpingSettings>, false),
    })),
    ctx.define(rangeSetting({
      id: `audio.${voice}.spread`,
      card: 'audio',
      label: 'Spread',
      panelLabel: `${prefix} spread`,
      min: 0,
      max: AUDIO_UI_MAX,
      step: 1,
      slider: () => sliderFromAudioSpread(ctx.settings()[keys.spread]),
      format: () => formatAudioSpread(ctx.settings()[keys.spread]),
      valueWidth: VOICE_VALUE_WIDTH,
      onInput: (value) => ctx.update({
        [keys.spread]: audioSpreadFromSlider(value),
      } as Partial<DotpingSettings>, false),
    })),
    // `Attack` (spec `Proposed: an Attack for the impact sounds`): the rise
    // of each impact, on the spin `Attack`'s scale. `Release` (was `Sound
    // Len.`, id kept for My Panel rows): the fall from the peak to silence.
    ctx.define(rangeSetting({
      id: `audio.${voice}.attack`,
      card: 'audio',
      label: 'Attack',
      panelLabel: `${prefix} attack`,
      min: 0,
      max: ATTACK_SLIDER_MAX,
      step: 1,
      slider: () => sliderFromAttack(ctx.settings()[keys.attack]),
      format: () => formatMs(ctx.settings()[keys.attack]),
      valueWidth: VOICE_VALUE_WIDTH,
      onInput: (value) => ctx.update({
        [keys.attack]: attackFromSlider(value),
      } as Partial<DotpingSettings>, false),
    })),
    ctx.define(rangeSetting({
      id: `audio.${voice}.length`,
      card: 'audio',
      label: 'Release',
      panelLabel: `${prefix} release`,
      min: 0,
      max: AUDIO_UI_MAX,
      step: 1,
      slider: () => sliderFromAudioDuration(ctx.settings()[keys.release]),
      format: () => formatAudioDuration(ctx.settings()[keys.release]),
      valueWidth: VOICE_VALUE_WIDTH,
      onInput: (value) => ctx.update({
        [keys.release]: audioDurationFromSlider(value),
      } as Partial<DotpingSettings>, false),
    })),
    volumeControl(ctx, voice, keys.volume, VOICE_VALUE_WIDTH),
  ];
}
