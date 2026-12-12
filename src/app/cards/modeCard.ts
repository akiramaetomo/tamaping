import { SETTING_RANGES, type CollisionMode, type DotCombiMode, type GravityMode, type TiltMode } from '../../sim/settings';
import type { ControlDefinition } from '../controlRegistry';
import { createSettingsSection } from '../controls';
import { actionControl, rangeSetting, selectSetting, toggleSetting } from '../settingControls';
import {
  LOG_UI_MAX,
  formatGravityCoreRadius,
  formatGravityStrength,
  formatTiltStrength,
  gravityCoreRadiusFromSlider,
  gravityStrengthFromSlider,
  sliderFromGravityCoreRadius,
  sliderFromGravityStrength,
  sliderFromTiltStrength,
  tiltStrengthFromSlider,
} from '../settingScales';
import type { CardContext } from './cardContext';

export type ModeCardActions = {
  random(): void;
  flash(): void;
  name(): void;
};

// The Mode card rows: Particle Model, Particle linking with its link options,
// `Ball Attraction` (the Ball's pull on the dots, shown as `Gravity` before
// 2026-12-13: its mode, strength, core and reaction, in one foldable section
// whose title says the mode), and Tilt.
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

  // `Ball Attraction` (the setting `gravityMode`; ids and stored values are
  // the old `Gravity` ones, so presets and My Panel picks carry over). The
  // section title shows the mode, so a closed section still says whether the
  // Ball pulls.
  let attractionTitle: HTMLElement | null = null;
  const syncAttractionTitle = () => {
    if (attractionTitle) {
      attractionTitle.textContent = `Ball Attraction · ${ATTRACTION_NAMES[ctx.settings().gravityMode]}`;
    }
  };
  const attractionOn = () => ctx.settings().gravityMode !== 'none';
  const modeGravity = el(withSyncHook(selectSetting<GravityMode>({
    id: 'mode.gravity',
    card: 'mode',
    label: 'Mode',
    panelLabel: 'Ball attraction',
    options: GRAVITY_MODES_SHOWN.map((mode): [GravityMode, string] => [mode, ATTRACTION_NAMES[mode]]),
    read: () => ctx.settings().gravityMode,
    onChange: (value) => {
      ctx.update({ gravityMode: value as GravityMode });
      // The copy that was changed is not synced again, so its title is set here.
      syncAttractionTitle();
    },
  }), syncAttractionTitle));
  const modeGravityStrength = el(rangeSetting({
    id: 'mode.gravityStrength',
    card: 'mode',
    label: 'Strength',
    panelLabel: 'Ball attraction strength',
    min: 0,
    max: LOG_UI_MAX,
    step: 1,
    slider: () => sliderFromGravityStrength(ctx.settings().gravityStrength),
    format: () => formatGravityStrength(ctx.settings().gravityStrength),
    onInput: (value) => ctx.update({ gravityStrength: gravityStrengthFromSlider(value) }),
    enabled: attractionOn,
  }));

  // `Core` (was `Gravity core`): the Ball pulls as a uniform sphere of `Core radius` (or
  // the Ball's, if larger). Off: the fade, as before. The radius only
  // changes the pull inside it; outside, the pull is the same for any radius.
  const modeGravityCore = el(toggleSetting({
    id: 'mode.gravityCore',
    card: 'mode',
    label: 'Core',
    panelLabel: 'Ball attraction core',
    read: () => ctx.settings().gravityCore,
    enabled: attractionOn,
    onChange: (checked) => ctx.update({ gravityCore: checked }),
  }));
  const modeGravityCoreRadius = el(rangeSetting({
    id: 'mode.gravityCoreRadius',
    card: 'mode',
    label: 'Core radius',
    panelLabel: 'Ball attraction core radius',
    min: 0,
    max: LOG_UI_MAX,
    step: 1,
    slider: () => sliderFromGravityCoreRadius(ctx.settings().gravityCoreRadius),
    format: () => formatGravityCoreRadius(ctx.settings().gravityCoreRadius),
    onInput: (value) => ctx.update({ gravityCoreRadius: gravityCoreRadiusFromSlider(value) }),
    enabled: () => attractionOn() && ctx.settings().gravityCore,
  }));

  // `Reaction` (was `Gravity reaction`): the dots pull a released Ball back
  // (Newton's third law). Not a force of its own: the other half of the
  // attraction, so it does nothing while the attraction is `Off`. Off by
  // default: the attraction is one-way, as before.
  const modeGravityReaction = el(toggleSetting({
    id: 'mode.gravityReaction',
    card: 'mode',
    label: 'Reaction',
    panelLabel: 'Ball attraction reaction',
    read: () => ctx.settings().gravityReaction,
    enabled: attractionOn,
    onChange: (checked) => ctx.update({ gravityReaction: checked }),
  }));

  // `Tilt`: the table tilted, the same downhill pull on every dot and the
  // released Ball (`tilt.ts`). Not the Ball's attraction. `1.00G` is the
  // table stood upright, `0.10G` about 6°. `Device`: the device is the
  // table; `Tilt strength` is the factor on its real tilt.
  const modeTilt = el(selectSetting<TiltMode>({
    id: 'mode.tilt',
    card: 'mode',
    label: 'Tilt',
    panelLabel: 'Tilt',
    options: [
      ['off', 'Off'],
      ['fixed', 'Fixed'],
      ['device', 'Device'],
    ],
    read: () => ctx.settings().tiltMode,
    onChange: (value) => ctx.update({ tiltMode: value as TiltMode }),
  }));
  const modeTiltStrength = el(rangeSetting({
    id: 'mode.tiltStrength',
    card: 'mode',
    label: 'Tilt strength',
    panelLabel: 'Tilt strength',
    min: 0,
    max: LOG_UI_MAX,
    step: 1,
    slider: () => sliderFromTiltStrength(ctx.settings().tiltStrength),
    format: () => formatTiltStrength(ctx.settings().tiltStrength),
    onInput: (value) => ctx.update({ tiltStrength: tiltStrengthFromSlider(value) }),
    enabled: () => ctx.settings().tiltMode !== 'off',
  }));
  // `Dead zone`: in `Device`, a tilt below it counts as level; the pull
  // grows from 0 at its edge (`deadZoneShare`).
  const modeTiltDeadZone = el(rangeSetting({
    id: 'mode.tiltDeadZone',
    card: 'mode',
    label: 'Dead zone',
    panelLabel: 'Tilt dead zone',
    min: SETTING_RANGES.tiltDeadZone[0],
    max: SETTING_RANGES.tiltDeadZone[1],
    step: 1,
    slider: () => ctx.settings().tiltDeadZone,
    format: () => `${Math.round(ctx.settings().tiltDeadZone)}°`,
    onInput: (value) => ctx.update({ tiltDeadZone: value }),
    enabled: () => ctx.settings().tiltMode === 'device',
  }));

  const attraction = createSettingsSection('mode.attraction', 'Ball Attraction', [
    modeGravity,
    modeGravityStrength,
    modeGravityCore,
    modeGravityCoreRadius,
    modeGravityReaction,
  ]);
  attractionTitle = attraction.querySelector('summary');
  syncAttractionTitle();

  return [
    modeModel,
    modeLinking,
    linkOptions,
    attraction,
    modeTilt,
    modeTiltStrength,
    modeTiltDeadZone,
  ];
}

// The names `Ball Attraction` shows for the stored `gravityMode` values.
const ATTRACTION_NAMES: Record<GravityMode, string> = {
  none: 'Off',
  gravity: 'Attract',
  antigravity: 'Repel',
};
const GRAVITY_MODES_SHOWN: GravityMode[] = ['none', 'gravity', 'antigravity'];

// Runs `hook` after each live copy of the control syncs (a preset load, a My
// Panel edit), so text outside the row can follow the setting.
function withSyncHook(definition: ControlDefinition, hook: () => void): ControlDefinition {
  return {
    ...definition,
    create: (label, changed) => {
      const instance = definition.create(label, changed);
      return {
        ...instance,
        sync: () => {
          instance.sync();
          hook();
        },
      };
    },
  };
}
