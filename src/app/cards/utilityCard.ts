import {
  ATTACK_TEST_OPTIONS,
  DEFAULT_ATTACK_TEST_MODE,
  DEFAULT_LOOKAHEAD_MS,
  DEFAULT_STEAL_FADE_MS,
  DEFAULT_TRIGGER_TEST_MODE,
  LOOKAHEAD_OPTIONS,
  STEAL_FADE_OPTIONS,
  TRIGGER_TEST_OPTIONS,
  type AttackTestMode,
  type LookaheadMs,
  type StealFadeMs,
  type TriggerTestMode,
} from '../../audio/triggerTiming';
import type { ControlDefinition } from '../controlRegistry';
import { actionControl, selectSetting, toggleSetting } from '../settingControls';
import type { CardContext } from './cardContext';

// The audio engine's comparison setters the Utility card drives.
export type AudioComparisonTarget = {
  setTriggerTestMode(mode: TriggerTestMode): void;
  setStealFadeMs(ms: StealFadeMs): void;
  setAttackTestMode(mode: AttackTestMode): void;
  setLookaheadMs(ms: LookaheadMs): void;
};

export type UtilityCardDeps = {
  audio: AudioComparisonTarget;
  // After `Debug` changed the setting: physics diagnostics and the frame
  // profiler follow it.
  debugChanged(): void;
  copyDebug(button: HTMLButtonElement): void;
  reset(): void;
};

// The Utility card rows: Debug, the four audio comparison selects, Copy Debug
// and Reset.
export function buildUtilityCard(ctx: CardContext, deps: UtilityCardDeps): HTMLElement[] {
  const el = (definition: ControlDefinition) => ctx.define(definition);

  const debug = el(toggleSetting({
    id: 'utility.debug',
    card: 'utility',
    label: 'Debug',
    panelLabel: 'Debug',
    read: () => ctx.settings().debug,
    onChange: (checked) => {
      ctx.update({ debug: checked }, false, false);
      deps.debugChanged();
    },
  }));

  // Audio research comparison controls: session-only, not saved and not in
  // presets. Each starts at the engine's own default.
  let triggerTestMode: TriggerTestMode = DEFAULT_TRIGGER_TEST_MODE;
  let stealFadeMs: StealFadeMs = DEFAULT_STEAL_FADE_MS;
  let attackTestMode: AttackTestMode = DEFAULT_ATTACK_TEST_MODE;
  let lookaheadMs: LookaheadMs = DEFAULT_LOOKAHEAD_MS;
  const triggerTest = el(selectSetting<TriggerTestMode>({
    id: 'utility.triggerTest',
    card: 'utility',
    label: 'Trigger Test',
    panelLabel: 'Trigger Test',
    title: 'Start-time spread for same-frame impact sounds (not saved)',
    options: TRIGGER_TEST_OPTIONS,
    read: () => triggerTestMode,
    onChange: (value) => {
      triggerTestMode = value as TriggerTestMode;
      deps.audio.setTriggerTestMode(triggerTestMode);
    },
  }));
  const stealFade = el(selectSetting<StealFadeMs>({
    id: 'utility.stealFade',
    card: 'utility',
    label: 'Steal Fade',
    panelLabel: 'Steal Fade',
    title: 'Fade-out length for stolen voices, for comparison (not saved)',
    options: STEAL_FADE_OPTIONS,
    read: () => stealFadeMs,
    onChange: (value) => {
      stealFadeMs = Number(value) as StealFadeMs;
      deps.audio.setStealFadeMs(stealFadeMs);
    },
  }));
  const attackTest = el(selectSetting<AttackTestMode>({
    id: 'utility.attack',
    card: 'utility',
    label: 'Attack',
    panelLabel: 'Attack',
    title: 'Attack ramp shape for new voices, for comparison (not saved)',
    options: ATTACK_TEST_OPTIONS,
    read: () => attackTestMode,
    onChange: (value) => {
      attackTestMode = value as AttackTestMode;
      deps.audio.setAttackTestMode(attackTestMode);
    },
  }));
  const lookahead = el(selectSetting<LookaheadMs>({
    id: 'utility.lookahead',
    card: 'utility',
    label: 'Lookahead',
    panelLabel: 'Lookahead',
    title: 'Schedule voices this far ahead of the audio clock, for comparison (not saved)',
    options: LOOKAHEAD_OPTIONS,
    read: () => lookaheadMs,
    onChange: (value) => {
      lookaheadMs = Number(value) as LookaheadMs;
      deps.audio.setLookaheadMs(lookaheadMs);
    },
  }));
  const copyDebug = el(actionControl({
    id: 'utility.copyDebug',
    card: 'utility',
    label: 'Copy Debug',
    panelLabel: 'Copy Debug',
    title: 'Copy current debug diagnostics',
    onClick: (button) => {
      deps.copyDebug(button);
    },
  }));
  const reset = el(actionControl({
    id: 'utility.reset',
    card: 'utility',
    label: 'Reset',
    panelLabel: 'Reset',
    title: 'Reset scene with current settings and restart graphics',
    onClick: () => deps.reset(),
  }));

  return [debug, triggerTest, stealFade, attackTest, lookahead, copyDebug, reset];
}
