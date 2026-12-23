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
import { rangeSetting, selectSetting, toggleSetting, type RangeSettingSpec } from '../settingControls';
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
import { DOT_WEAVE_MAX_COUNT } from '../../sim/dotWeave';
import { formatSizeSpread } from '../../sim/sizeSpread';
import type { CardContext } from './cardContext';
import { formatPercent, shapeEffectControls } from './shapeEffects';
import { crawlerRows } from './crawlerRows';
import { fishSkinRows } from './fishSkinRows';
import { skinRows } from './skinRows';

// The Particles card rows: Count, Size, Size spread, Weight, Color, Skin, Shape and effects, and
// `Details` (Motion, Weave, Color, and the shape and effect details).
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
  // `Weave`: the dots avoid each other and the walls (`dotWeave.ts`).
  const weaveFits = () => ctx.settings().particleCount <= DOT_WEAVE_MAX_COUNT;
  const weaveActs = () => ctx.settings().particleWeave && weaveFits();
  const particleWeave = el(toggleSetting({
    id: 'particles.weave',
    card: 'particles',
    label: 'Weave',
    panelLabel: 'Particle weave',
    read: () => ctx.settings().particleWeave,
    onChange: (checked) => ctx.update({ particleWeave: checked }),
    enabled: weaveFits,
    note: () => (weaveFits() ? null : `Count up to ${DOT_WEAVE_MAX_COUNT}`),
  }));
  const particleWeaveAgility = el(rangeSetting({
    id: 'particles.weave-agility',
    card: 'particles',
    label: 'Agility',
    panelLabel: 'Particle weave agility',
    min: SETTING_RANGES.particleWeaveTurn[0],
    max: SETTING_RANGES.particleWeaveTurn[1],
    step: 10,
    slider: () => ctx.settings().particleWeaveTurn,
    format: () => `${Math.round(ctx.settings().particleWeaveTurn)}°/s`,
    onInput: (value) => ctx.update({ particleWeaveTurn: value }),
    enabled: weaveActs,
  }));
  const particleWeaveSight = el(rangeSetting({
    id: 'particles.weave-sight',
    card: 'particles',
    label: 'Sight',
    panelLabel: 'Particle weave sight',
    min: SETTING_RANGES.particleWeaveSight[0],
    max: SETTING_RANGES.particleWeaveSight[1],
    step: 0.1,
    slider: () => ctx.settings().particleWeaveSight,
    format: () => `${ctx.settings().particleWeaveSight.toFixed(1)} s`,
    onInput: (value) => ctx.update({ particleWeaveSight: value }),
    enabled: weaveActs,
  }));
  // Koi keep their own colours, so the dots' colour and speed glow then show
  // in the trail, the rays and the afterglow only.
  // Crawlers keep their skins' colours and show no effects; `Plain` takes
  // the dot's colour.
  const dotColorSeen = () => {
    const { particleShape, particleFishSkin, particleFxRays, particleFxTrail, particleFxAfterglow } = ctx.settings();
    if (particleShape === 'crawler') return ctx.settings().particleCrawlerSkin === 'plain';
    return particleShape !== 'fish' || particleFishSkin === 'off'
      || particleFxRays || particleFxTrail || particleFxAfterglow;
  };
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
    enabled: dotColorSeen,
  }));
  // `Skin`, its colours and `Gloss` (shared with the Ball card), made after
  // `Color` as they sit on the card; `Rim %` reads whether a skin is drawn.
  const skin = skinRows(ctx, 'particles', PARTICLE_SKIN_CHOICES);
  const fishSkin = fishSkinRows(ctx, skin.rows);
  const crawler = crawlerRows(ctx);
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
    // A drawn skin has its own glass rim and koi have none, so the slider has
    // no effect then; of the crawlers' skins only `Plain` has a rim.
    enabled: () => !skin.skinDrawn() && !fishSkin.koiDrawn()
      && (!crawler.crawler() || ctx.settings().particleCrawlerSkin === 'plain'),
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
    enabled: dotColorSeen,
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
    enabled: dotColorSeen,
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
    enabled: dotColorSeen,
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

  // `Shape` first and the skin of that shape under it (the user, 2026-12-20:
  // the shape decides what the rest means).
  return [
    shapeEffects.shape,
    ...skin.rows,
    fishSkin.line,
    crawler.line,
    particleCount,
    particleSize,
    particleSizeSpread,
    particleWeight,
    particleColor,
    shapeEffects.effects,
    createSettingsSection('particles.details', 'Details', [
      crawler.details,
      createSettingsSubgroup('Motion', [particleDamping, crawler.resistance]),
      createSettingsSubgroup(particleWeave, [particleWeaveAgility, particleWeaveSight], true),
      createSettingsSubgroup(crawler.crawl, [crawler.wander, crawler.turns, crawler.sway, crawler.pulse], true),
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
