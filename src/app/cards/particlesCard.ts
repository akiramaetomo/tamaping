import {
  PARTICLE_COUNT_CHOICES,
  PARTICLE_SKIN_CHOICES,
  SETTING_RANGES,
  skinHasClearGlass,
  type ParticleGlowMode,
  type ParticlePalette,
} from '../../sim/settings';
import type { ControlDefinition, ControlRegistry } from '../controlRegistry';
import { createSettingsSection, createSettingsSubgroup } from '../controls';
import { rangeSetting, selectSetting, type RangeSettingSpec } from '../settingControls';
import {
  AUDIO_UI_MAX,
  DAMPING_UI_MAX,
  LOG_UI_MAX,
  PARTICLE_GLOW_VIVIDNESS_MAX,
  brightnessResponseFromSlider,
  dampingFromSlider,
  formatBrightnessResponse,
  formatDamping,
  formatVividness,
  formatWeight,
  particleWeightFromSlider,
  sliderFromBrightnessResponse,
  sliderFromDamping,
  sliderFromParticleWeight,
} from '../settingScales';
import { formatSizeSpread } from '../../sim/sizeSpread';
import type { CardContext } from './cardContext';
import { formatPercent, shapeEffectControls } from './shapeEffects';
import { skinRows } from './skinRows';

// The Particles card rows: Count, Size, Size spread, Weight, Color, Skin, Shape and effects, and
// `Details` (Motion, Color, and the shape and effect details).
// The dots' `Spin damping` is on the Spin card (`spinCard.ts`).
// `decorateSize` lets the app show the particle load next to every copy of
// the Size value.
export function buildParticlesCard(
  ctx: CardContext,
  controls: ControlRegistry,
  decorateSize: RangeSettingSpec['decorate'],
): HTMLElement[] {
  const el = (definition: ControlDefinition) => ctx.define(definition);

  const particleCount = el(selectSetting<number>({
    id: 'particles.count',
    card: 'particles',
    label: 'Count',
    panelLabel: 'Particle count',
    options: PARTICLE_COUNT_CHOICES.map(
      (count): [number, string] => [count, `${count}`],
    ),
    read: () => ctx.settings().particleCount,
    onChange: (value) => ctx.update({ particleCount: Number(value) }),
  }));
  const particleSize = el(rangeSetting({
    id: 'particles.size',
    card: 'particles',
    label: 'Size',
    panelLabel: 'Particle size',
    min: SETTING_RANGES.particleRadius[0],
    max: SETTING_RANGES.particleRadius[1],
    step: 1,
    slider: () => ctx.settings().particleRadius,
    format: () => `${ctx.settings().particleRadius}`,
    onInput: (value) => ctx.update({ particleRadius: value }),
    decorate: decorateSize,
  }));
  // `Size spread`: each dot its own size around `Size` (`sizeSpread.ts`).
  const particleSizeSpread = el(rangeSetting({
    id: 'particles.sizeSpread',
    card: 'particles',
    label: 'Size spread',
    panelLabel: 'Particle size spread',
    min: SETTING_RANGES.particleSizeSpread[0],
    max: SETTING_RANGES.particleSizeSpread[1],
    step: 0.05,
    slider: () => ctx.settings().particleSizeSpread,
    format: () => formatSizeSpread(ctx.settings().particleSizeSpread),
    onInput: (value) => ctx.update({ particleSizeSpread: value }),
  }));
  const particleWeight = el(rangeSetting({
    id: 'particles.weight',
    card: 'particles',
    label: 'Weight',
    panelLabel: 'Particle weight',
    min: 0,
    max: LOG_UI_MAX,
    step: 1,
    slider: () => sliderFromParticleWeight(ctx.settings().particleMass),
    format: () => formatWeight(ctx.settings().particleMass),
    onInput: (value) => ctx.update({ particleMass: particleWeightFromSlider(value) }),
  }));
  const particleDamping = el(rangeSetting({
    id: 'particles.damping',
    card: 'particles',
    label: 'Damping',
    panelLabel: 'Particle damping',
    min: 0,
    max: DAMPING_UI_MAX,
    step: 1,
    slider: () => sliderFromDamping(ctx.settings().particleLinearDamping),
    format: () => formatDamping(ctx.settings().particleLinearDamping),
    onInput: (value) => ctx.update({ particleLinearDamping: dampingFromSlider(value) }),
  }));
  const particleColor = el(selectSetting<ParticlePalette>({
    id: 'particles.color',
    card: 'particles',
    label: 'Color',
    panelLabel: 'Particle color',
    options: [
      ['blue', 'Blue'],
      ['green', 'Green'],
      ['yellow', 'Yellow'],
      ['red', 'Red'],
      ['pink', 'Pink'],
      ['orange', 'Orange'],
      ['white', 'White'],
      ['pastel', 'Pastel'],
      ['colorful', 'Colorful'],
    ],
    read: () => ctx.settings().particlePalette,
    onChange: (value) => ctx.update({ particlePalette: value as ParticlePalette }, false),
  }));
  // `Skin`, its colours and `Gloss` (shared with the Ball card), made after
  // `Color` as they sit on the card; `Rim %` reads whether a skin is drawn.
  const skin = skinRows(ctx, 'particles', PARTICLE_SKIN_CHOICES);
  const particleRimWidth = el(rangeSetting({
    id: 'particles.rim',
    card: 'particles',
    label: 'Rim %',
    panelLabel: 'Particle rim %',
    min: SETTING_RANGES.particleRimWidth[0],
    max: SETTING_RANGES.particleRimWidth[1],
    step: 5,
    slider: () => ctx.settings().particleRimWidth,
    format: () => `${ctx.settings().particleRimWidth}%`,
    onInput: (value) => ctx.update({ particleRimWidth: value }, false),
    // A drawn skin has its own glass rim, so the slider has no effect then.
    enabled: () => !skin.skinDrawn(),
  }));
  const particleGlow = el(selectSetting<ParticleGlowMode>({
    id: 'particles.glow',
    card: 'particles',
    label: 'Glow',
    panelLabel: 'Glow',
    options: [
      ['gold', 'Gold'],
      ['white', 'White'],
      ['cyan', 'Cyan'],
      ['pink', 'Pink'],
      ['red', 'Red'],
      ['green', 'Green'],
      ['rainbow', 'Rainbow'],
    ],
    read: () => ctx.settings().particleGlowMode,
    onChange: (value) => ctx.update({ particleGlowMode: value as ParticleGlowMode }, false),
  }));
  const particleBrightness = el(rangeSetting({
    id: 'particles.bright',
    card: 'particles',
    label: 'Bright',
    panelLabel: 'Bright',
    min: 0,
    max: AUDIO_UI_MAX,
    step: 1,
    slider: () => sliderFromBrightnessResponse(ctx.settings().particleBrightnessResponse),
    format: () => formatBrightnessResponse(ctx.settings().particleBrightnessResponse),
    onInput: (value) => ctx.update({
      particleBrightnessResponse: brightnessResponseFromSlider(value),
    }, false),
  }));
  const particleVivid = el(rangeSetting({
    id: 'particles.vivid',
    card: 'particles',
    label: 'Vivid',
    panelLabel: 'Vivid',
    min: 0,
    max: PARTICLE_GLOW_VIVIDNESS_MAX,
    step: 0.05,
    slider: () => ctx.settings().particleGlowVividness,
    format: () => formatVividness(ctx.settings().particleGlowVividness),
    onInput: (value) => ctx.update({ particleGlowVividness: value }, false),
  }));
  // The glass of a marble skin alone; `Opacity` above it is the whole dot.
  const particleGlass = el(rangeSetting({
    id: 'particles.glass',
    card: 'particles',
    label: 'Glass',
    panelLabel: 'Particle glass',
    min: SETTING_RANGES.particleSkinGlass[0],
    max: SETTING_RANGES.particleSkinGlass[1],
    step: 0.05,
    slider: () => ctx.settings().particleSkinGlass,
    format: () => formatPercent(ctx.settings().particleSkinGlass),
    enabled: () => skin.skinDrawn() && skinHasClearGlass(ctx.settings().particleSkin),
    onInput: (value) => ctx.update({ particleSkinGlass: value }, false),
  }));
  const shapeEffects = shapeEffectControls(ctx, controls, 'particles');

  return [
    particleCount,
    particleSize,
    particleSizeSpread,
    particleWeight,
    particleColor,
    ...skin.rows,
    shapeEffects.shape,
    shapeEffects.effects,
    createSettingsSection('particles.details', 'Details', [
      createSettingsSubgroup('Motion', [particleDamping]),
      createSettingsSubgroup('Color', [
        particleRimWidth,
        particleGlow,
        particleBrightness,
        particleVivid,
        shapeEffects.opacity,
        particleGlass,
      ]),
      ...shapeEffects.details,
    ]),
  ];
}
