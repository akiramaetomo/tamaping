import {
  BALL_SKIN_CHOICES,
  SETTING_RANGES,
  type BallPalette,
  type ControlBallMode,
} from '../../sim/settings';
import type { ControlDefinition, ControlRegistry } from '../controlRegistry';
import { createSettingsSection, createSettingsSubgroup } from '../controls';
import { rangeSetting, selectSetting, toggleSetting } from '../settingControls';
import {
  AUDIO_UI_MAX,
  DAMPING_UI_MAX,
  WEIGHT_UI_MAX,
  controlBallSizeFromSlider,
  dampingFromSlider,
  formatControlBallSize,
  formatDamping,
  formatWeight,
  sliderFromControlBallSize,
  sliderFromDamping,
  sliderFromWeight,
  weightFromSlider,
} from '../settingScales';
import type { CardContext } from './cardContext';
import { ballCrawlerRows } from './crawlerRows';
import { fishSkinRows } from './fishSkinRows';
import { shapeEffectControls } from './shapeEffects';
import { skinRows } from './skinRows';

// The Ball card rows: Size, Weight, Color, Skin, Shape and effects, and
// `Details` (Motion, Weave, Color, and the shape and effect details). The
// spin rows are on the Spin card (`spinCard.ts`). Spec: `Proposed: tidy the
// Ball card, and a Skin choice`.
export function buildBallCard(ctx: CardContext, controls: ControlRegistry): HTMLElement[] {
  const el = (definition: ControlDefinition) => ctx.define(definition);

  const ballMode = el(selectSetting<ControlBallMode>({
    id: 'ball.mode',
    card: 'ball',
    label: 'Ball mode',
    panelLabel: 'Ball mode',
    options: [
      ['persistent', 'Persistent'],
      ['touch', 'Touch'],
    ],
    read: () => ctx.settings().controlBallMode,
    onChange: (value) => ctx.update({ controlBallMode: value as ControlBallMode }),
  }));
  const ballSize = el(rangeSetting({
    id: 'ball.size',
    card: 'ball',
    label: 'Size',
    panelLabel: 'Ball size',
    min: 0,
    max: AUDIO_UI_MAX,
    step: 1,
    slider: () => sliderFromControlBallSize(ctx.settings().controlBallRadius),
    format: () => formatControlBallSize(ctx.settings().controlBallRadius),
    onInput: (value) => ctx.update({ controlBallRadius: controlBallSizeFromSlider(value) }),
  }));
  const ballWeight = el(rangeSetting({
    id: 'ball.weight',
    card: 'ball',
    label: 'Weight',
    panelLabel: 'Ball weight',
    min: 0,
    max: WEIGHT_UI_MAX,
    step: 1,
    slider: () => sliderFromWeight(ctx.settings().controlBallMass),
    format: () => formatWeight(ctx.settings().controlBallMass),
    onInput: (value) => ctx.update({ controlBallMass: weightFromSlider(value) }),
  }));
  const ballDamping = el(rangeSetting({
    id: 'ball.damping',
    card: 'ball',
    label: 'Damping',
    panelLabel: 'Ball damping',
    min: 0,
    max: DAMPING_UI_MAX,
    step: 1,
    slider: () => sliderFromDamping(ctx.settings().controlBallLinearDamping),
    format: () => formatDamping(ctx.settings().controlBallLinearDamping),
    onInput: (value) => ctx.update({ controlBallLinearDamping: dampingFromSlider(value) }),
  }));
  const ballWeave = el(toggleSetting({
    id: 'ball.weave',
    card: 'ball',
    label: 'Weave',
    panelLabel: 'Ball weave',
    read: () => ctx.settings().ballWeave,
    onChange: (checked) => ctx.update({ ballWeave: checked }),
  }));
  const ballWeaveAgility = el(rangeSetting({
    id: 'ball.weave-agility',
    card: 'ball',
    label: 'Agility',
    panelLabel: 'Ball weave agility',
    min: SETTING_RANGES.ballWeaveAgility[0],
    max: SETTING_RANGES.ballWeaveAgility[1],
    step: 1,
    slider: () => ctx.settings().ballWeaveAgility,
    format: () => `${Math.round(ctx.settings().ballWeaveAgility)}`,
    onInput: (value) => ctx.update({ ballWeaveAgility: value }),
    enabled: () => ctx.settings().ballWeave,
  }));
  const ballWeaveSight = el(rangeSetting({
    id: 'ball.weave-sight',
    card: 'ball',
    label: 'Sight',
    panelLabel: 'Ball weave sight',
    min: SETTING_RANGES.ballWeaveSight[0],
    max: SETTING_RANGES.ballWeaveSight[1],
    step: 1,
    slider: () => ctx.settings().ballWeaveSight,
    format: () => `${Math.round(ctx.settings().ballWeaveSight)}`,
    onInput: (value) => ctx.update({ ballWeaveSight: value }),
    enabled: () => ctx.settings().ballWeave,
  }));
  const ballWeaveWalls = el(toggleSetting({
    id: 'ball.weave-walls',
    card: 'ball',
    label: 'Walls',
    panelLabel: 'Ball weave walls',
    read: () => ctx.settings().ballWeaveWalls,
    onChange: (checked) => ctx.update({ ballWeaveWalls: checked }),
    enabled: () => ctx.settings().ballWeave,
  }));
  // A koi keeps its own colours, so the Ball's colour then shows in the
  // trail, the rays and the afterglow only.
  const ballColorSeen = () => {
    const { ballShape, ballFishSkin, ballCrawlerSkin, ballFxRays, ballFxTrail, ballFxAfterglow } = ctx.settings();
    // A crawler keeps its skin's colours, except `Plain`; its effects do not
    // apply.
    if (ballShape === 'crawler') return ballCrawlerSkin === 'plain';
    return ballShape !== 'fish' || ballFishSkin === 'off' || ballFxRays || ballFxTrail || ballFxAfterglow;
  };
  const ballColor = el(selectSetting<BallPalette>({
    id: 'ball.color',
    card: 'ball',
    label: 'Color',
    panelLabel: 'Ball color',
    options: [
      ['black', 'Black'],
      ['blue', 'Blue'],
      ['green', 'Green'],
      ['yellow', 'Yellow'],
      ['red', 'Red'],
      ['pink', 'Pink'],
      ['orange', 'Orange'],
      ['white', 'White'],
    ],
    read: () => ctx.settings().controlBallPalette,
    onChange: (value) => ctx.update({ controlBallPalette: value as BallPalette }, false),
    enabled: ballColorSeen,
  }));
  // `Skin` (`Plain`, a simple design, a marble or the strobe disc), its
  // colours and `Gloss`, shared with the Particles card. A separate choice
  // from `Shape` (the outline); a skin shows only on `Circle`. `Color` sets
  // the trail and afterglow, and tints a skin in `Palette colors`.
  const skin = skinRows(ctx, 'ball', BALL_SKIN_CHOICES);
  // The fish's own `Skin`, `Plain` or one `Koi` coat, in place of the
  // round body's while `Shape` is `Fish`.
  const fishSkin = fishSkinRows(ctx, skin.rows, 'ball');
  // `Crawler`: its own skins under `Shape`, its body's form in `Details`.
  const crawler = ballCrawlerRows(ctx);
  const ballRim = el(toggleSetting({
    id: 'ball.rim',
    card: 'ball',
    label: 'Rim',
    panelLabel: 'Ball rim',
    read: () => ctx.settings().controlBallRimEnabled,
    onChange: (checked) => ctx.update({ controlBallRimEnabled: checked }, false),
    // A drawn skin has its own glass rim and a koi has none, so the toggle
    // has no effect then.
    // A crawler has no edge (the look the user chose for `Plain`).
    enabled: () => !skin.skinDrawn() && !fishSkin.koiDrawn() && !crawler.crawler(),
  }));
  const shapeEffects = shapeEffectControls(ctx, controls, 'ball');

  // As the Particles card: `Shape` first and its `Skin` under it (spec
  // `Proposed: the Ball card in the Particles card's order`).
  return [
    shapeEffects.shape,
    ...skin.rows,
    fishSkin.line,
    crawler.line,
    ballSize,
    ballWeight,
    ballColor,
    shapeEffects.effects,
    createSettingsSection('ball.details', 'Details', [
      crawler.details,
      createSettingsSubgroup('Motion', [ballMode, ballDamping]),
      // Folds like the effect groups: the rows show while `Weave` is on.
      createSettingsSubgroup(ballWeave, [ballWeaveAgility, ballWeaveSight, ballWeaveWalls], true),
      createSettingsSubgroup('Color', [ballRim, shapeEffects.opacity]),
      ...shapeEffects.details,
    ]),
  ];
}
