import type { CollisionMode, DotCombiMode, GravityMode } from '../../sim/settings';
import type { ControlDefinition } from '../controlRegistry';
import { actionControl, rangeSetting, selectSetting, toggleSetting } from '../settingControls';
import {
  LOG_UI_MAX,
  formatGravityCoreRadius,
  formatGravityStrength,
  gravityCoreRadiusFromSlider,
  gravityStrengthFromSlider,
  sliderFromGravityCoreRadius,
  sliderFromGravityStrength,
} from '../settingScales';
import type { CardContext } from './cardContext';

export type ModeCardActions = {
  random(): void;
  flash(): void;
  name(): void;
};

// The Mode card rows: Particle Model, Particle linking with its link options,
// Gravity, its strength, its core and its reaction on the Ball.
export function buildModeCard(ctx: CardContext, actions: ModeCardActions): HTMLElement[] {
  const el = (definition: ControlDefinition) => ctx.define(definition);
  const flashTitle = 'Arrange particles around the ball';
  const nameTitle = 'Arrange particles into the current preset name';

  const modeModel = el(selectSetting<CollisionMode>({
    id: 'mode.model',
    card: 'mode',
    label: 'Particle Model',
    panelLabel: 'Particle Model',
    options: [
      ['independence-overlapping', 'Independent overlap'],
      ['collision-physical', 'Physical collision'],
    ],
    read: () => ctx.settings().collisionMode,
    onChange: (value) => ctx.update({ collisionMode: value as CollisionMode }),
  }));
  const modeLinking = el(selectSetting<DotCombiMode>({
    id: 'mode.linking',
    card: 'mode',
    label: 'Particle linking',
    panelLabel: 'Particle linking',
    options: [
      ['off', 'Off'],
      ['velocity', 'Velocity'],
    ],
    read: () => ctx.settings().dotCombiMode,
    onChange: (value) => ctx.update({ dotCombiMode: value as DotCombiMode }),
  }));
  const modeLeader = el(toggleSetting({
    id: 'mode.leader',
    card: 'mode',
    label: 'No.1',
    panelLabel: 'No.1',
    primaryClassName: 'hud__link-leader',
    read: () => ctx.settings().particleLeaderVisible,
    enabled: () => ctx.settings().dotCombiMode === 'velocity',
    onChange: (checked) => ctx.update({ particleLeaderVisible: checked }, false),
  }));
  const modeRandom = el(actionControl({
    id: 'mode.random',
    card: 'mode',
    label: 'Random',
    panelLabel: 'Random',
    title: 'Scatter particles to random starting positions',
    primaryClassName: 'hud__link-random',
    onClick: () => actions.random(),
  }));
  const modeFlash = el(actionControl({
    id: 'mode.flash',
    card: 'mode',
    label: 'Flash',
    panelLabel: 'Flash',
    title: flashTitle,
    primaryClassName: 'hud__link-flash',
    onClick: () => actions.flash(),
  }));
  const modeName = el(actionControl({
    id: 'mode.name',
    card: 'mode',
    label: 'Name',
    panelLabel: 'Name',
    title: nameTitle,
    primaryClassName: 'hud__link-name',
    onClick: () => {
      actions.name();
    },
  }));

  const linkOptions = document.createElement('div');
  linkOptions.className = 'hud__link-options';
  linkOptions.append(modeLeader, modeRandom, modeFlash, modeName);

  const modeGravity = el(selectSetting<GravityMode>({
    id: 'mode.gravity',
    card: 'mode',
    label: 'Gravity',
    panelLabel: 'Gravity',
    options: [
      ['none', 'Zero-G'],
      ['gravity', 'Gravity'],
      ['antigravity', 'Anti-gravity'],
    ],
    read: () => ctx.settings().gravityMode,
    onChange: (value) => ctx.update({ gravityMode: value as GravityMode }),
  }));
  const modeGravityStrength = el(rangeSetting({
    id: 'mode.gravityStrength',
    card: 'mode',
    label: 'Gravity strength',
    panelLabel: 'Gravity strength',
    min: 0,
    max: LOG_UI_MAX,
    step: 1,
    slider: () => sliderFromGravityStrength(ctx.settings().gravityStrength),
    format: () => formatGravityStrength(ctx.settings().gravityStrength),
    onInput: (value) => ctx.update({ gravityStrength: gravityStrengthFromSlider(value) }),
  }));

  // `Gravity core`: the Ball pulls as a uniform sphere of `Core radius` (or
  // the Ball's, if larger). Off: the fade, as before. The radius only
  // changes the pull inside it; outside, the pull is the same for any radius.
  const modeGravityCore = el(toggleSetting({
    id: 'mode.gravityCore',
    card: 'mode',
    label: 'Gravity core',
    panelLabel: 'Gravity core',
    read: () => ctx.settings().gravityCore,
    onChange: (checked) => ctx.update({ gravityCore: checked }),
  }));
  const modeGravityCoreRadius = el(rangeSetting({
    id: 'mode.gravityCoreRadius',
    card: 'mode',
    label: 'Core radius',
    panelLabel: 'Core radius',
    min: 0,
    max: LOG_UI_MAX,
    step: 1,
    slider: () => sliderFromGravityCoreRadius(ctx.settings().gravityCoreRadius),
    format: () => formatGravityCoreRadius(ctx.settings().gravityCoreRadius),
    onInput: (value) => ctx.update({ gravityCoreRadius: gravityCoreRadiusFromSlider(value) }),
    enabled: () => ctx.settings().gravityCore,
  }));

  // `Gravity reaction`: the dots pull a released Ball back (Newton's third
  // law). Off by default: Gravity is one-way, as before.
  const modeGravityReaction = el(toggleSetting({
    id: 'mode.gravityReaction',
    card: 'mode',
    label: 'Gravity reaction',
    panelLabel: 'Gravity reaction',
    read: () => ctx.settings().gravityReaction,
    onChange: (checked) => ctx.update({ gravityReaction: checked }),
  }));

  return [
    modeModel,
    modeLinking,
    linkOptions,
    modeGravity,
    modeGravityStrength,
    modeGravityCore,
    modeGravityCoreRadius,
    modeGravityReaction,
  ];
}
