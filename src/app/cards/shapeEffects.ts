import { FX_RANGES, SETTING_RANGES, type ParticleShape, type ShapeTurn } from '../../sim/settings';
import type { ControlDefinition, ControlRegistry } from '../controlRegistry';
import { createEffectToggleRow, createSettingsSubgroup } from '../controls';
import { rangeSetting, selectSetting, toggleSetting } from '../settingControls';
import type { CardContext } from './cardContext';

// Shapes and motion effects, stored in presets (round 10). One `Shape` per
// card; the effects below it are drawn over that shape. The Ball and
// Particles cards build their controls with the same builder, keyed by the
// settings prefix.
export type FxCard = 'ball' | 'particles';
type FxBoolKey = 'FxRays' | 'FxRaysTurn' | 'FxTrail' | 'FxAfterglow';
type FxNumKey =
  | 'ShapeCurve' | 'ShapeOpacity' | 'FxRaysCurve' | 'FxTrailOpacity' | 'FxTrailLength'
  | 'FxAfterglowStrength' | 'FxAfterglowLength';

const fxPrefix = (card: FxCard) => (card === 'ball' ? 'ball' : 'particle');
const fxKey = <K extends FxBoolKey | FxNumKey | 'Shape' | 'ShapeTurn'>(card: FxCard, key: K) =>
  `${fxPrefix(card)}${key}` as `${'ball' | 'particle'}${K}`;
const fxName = (card: FxCard) => (card === 'ball' ? 'Ball' : 'Particle');
// `Curve`: spike outline, 1 convex (brush tip), 0 straight, -1 concave.
const formatCurve = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}`;
export const formatPercent = (value: number) => `${Math.round(value * 100)}%`;

// The main rows (shape and effect toggles) and the `Details` groups that
// belong to them. An effect heading in `Details` is a live copy of its main
// toggle, kept in step by the control registry.
export function shapeEffectControls(ctx: CardContext, controls: ControlRegistry, card: FxCard) {
  const el = (definition: ControlDefinition) => ctx.define(definition);
  const shapeSelect = () => {
    const key = fxKey(card, 'Shape');
    // `Crawler` (the dots only) has a body behind the head, which the
    // physics lays, so a dots' shape reaches the physics too.
    return el(selectSetting<ParticleShape>({
      id: `${card}.shape`,
      card,
      label: 'Shape',
      panelLabel: `${fxName(card)} shape`,
      options: [
        ['circle', 'Circle'],
        ['star', 'Star'],
        ['fish', 'Fish'],
        ['sparkle', 'Sparkle'],
        ...(card === 'particles' ? [['crawler', 'Crawler'] as [ParticleShape, string]] : []),
      ],
      read: () => ctx.settings()[key],
      onChange: (value) => ctx.update({ [key]: value as ParticleShape }, card === 'particles'),
    }));
  };
  const fxToggle = (
    name: string,
    label: string,
    key: FxBoolKey,
    enabled?: () => boolean,
    panelName = label.toLowerCase(),
  ) => {
    const settingKey = fxKey(card, key);
    return el(toggleSetting({
      id: `${card}.fx${name}`,
      card,
      label,
      panelLabel: `${fxName(card)} ${panelName}`,
      read: () => ctx.settings()[settingKey],
      enabled,
      onChange: (checked) => ctx.update({ [settingKey]: checked }, false),
    }));
  };
  const fxRange = (
    id: string,
    label: string,
    panelName: string,
    key: FxNumKey,
    range: readonly [number, number],
    step: number,
    format: (value: number) => string,
    enabled?: () => boolean,
  ) => {
    const settingKey = fxKey(card, key);
    return el(rangeSetting({
      id: `${card}.${id}`,
      card,
      label,
      panelLabel: `${fxName(card)} ${panelName}`,
      min: range[0],
      max: range[1],
      step,
      slider: () => ctx.settings()[settingKey],
      format: () => format(ctx.settings()[settingKey]),
      enabled,
      onInput: (value) => ctx.update({ [settingKey]: value }, false),
    }));
  };
  const shapeOf = () => ctx.settings()[fxKey(card, 'Shape')];
  const fxOn = (key: FxBoolKey) => () => ctx.settings()[fxKey(card, key)];
  // A `Crawler` is drawn on its own (`crawlerLayer.ts`): the shape's turn and
  // the effects do not apply to it.
  const notCrawler = () => shapeOf() !== 'crawler';

  const shape = shapeSelect();
  // Shape `Turn`: `Motion` turns a star, fish or sparkle's front to the
  // direction of motion; `Spin` turns any shape with the body's physical
  // angle (a circle shows a spoke). Separate from the Rays `Turn`, so an
  // upright X can sit on a turning fish. The id stays `fxShapeTurn` for
  // saved My Panels.
  const turnKey = fxKey(card, 'ShapeTurn');
  const shapeTurn = el(selectSetting<ShapeTurn>({
    id: `${card}.fxShapeTurn`,
    card,
    label: 'Turn',
    panelLabel: `${fxName(card)} shape turn`,
    options: [
      ['off', 'Off'],
      ['motion', 'Motion'],
      ['spin', 'Spin'],
    ],
    read: () => ctx.settings()[turnKey],
    onChange: (value) => ctx.update({ [turnKey]: value as ShapeTurn }, false),
    enabled: notCrawler,
  }));
  shapeTurn.classList.add('hud__row--keep-visible');
  // `Turn time` (the dots only, a trial): how long the shape takes to face a
  // new direction of motion. Greyed unless the shape turns with the motion or
  // `Keel` (a trial) bends the path toward the facing.
  const turnTimeRows = card === 'ball' ? [] : [el(rangeSetting({
    id: 'particles.turnTime',
    card,
    label: 'Turn time',
    panelLabel: 'Particle turn time',
    min: SETTING_RANGES.particleTurnTime[0],
    max: SETTING_RANGES.particleTurnTime[1],
    step: 0.05,
    slider: () => ctx.settings().particleTurnTime,
    format: () => `${ctx.settings().particleTurnTime.toFixed(2)} s`,
    enabled: () => ctx.settings().particleKeel > 0
      || (shapeOf() !== 'circle' && notCrawler() && ctx.settings().particleShapeTurn === 'motion'),
    onInput: (value) => ctx.update({ particleTurnTime: value }, false),
  })), el(rangeSetting({
    id: 'particles.keel',
    card,
    label: 'Keel',
    panelLabel: 'Particle keel',
    min: SETTING_RANGES.particleKeel[0],
    max: SETTING_RANGES.particleKeel[1],
    step: 0.5,
    slider: () => ctx.settings().particleKeel,
    format: () => `${ctx.settings().particleKeel.toFixed(1)} /s`,
    enabled: () => ctx.settings().particleTurnTime > 0,
    onInput: (value) => ctx.update({ particleKeel: value }),
  }))];
  turnTimeRows.forEach((row) => row.classList.add('hud__row--keep-visible'));
  const shapeDetails = createSettingsSubgroup('Shape', [
    shapeTurn,
    ...turnTimeRows,
    // The Sparkle's own curve, so a Sparkle and Rays can differ.
    fxRange(
      'shapeCurve', 'Curve', 'sparkle curve', 'ShapeCurve', FX_RANGES.curve, 0.05, formatCurve,
      () => shapeOf() === 'sparkle',
    ),
  ], true);
  // `Opacity` is a look, so the card shows it in its `Color` group; the id
  // stays `shapeOpacity` for saved My Panels.
  const opacity = fxRange(
    'shapeOpacity',
    'Opacity',
    'shape opacity',
    'ShapeOpacity',
    card === 'ball' ? FX_RANGES.ballShapeOpacity : FX_RANGES.particleShapeOpacity,
    0.05,
    formatPercent,
  );
  const effectDetails = (name: string, rows: HTMLElement[]) => createSettingsSubgroup(
    controls.createInstance(`${card}.fx${name}`, null).element,
    rows,
    true,
  );

  const rays = fxToggle('Rays', 'Rays', 'FxRays', notCrawler);
  const raysDetails = effectDetails('Rays', [
    // `Turn`: Rays follow the direction of motion instead of a fixed X.
    fxToggle('RaysTurn', 'Turn', 'FxRaysTurn', fxOn('FxRays'), 'rays turn'),
    fxRange(
      'fxRaysCurve', 'Curve', 'rays curve', 'FxRaysCurve', FX_RANGES.curve, 0.05, formatCurve,
      fxOn('FxRays'),
    ),
  ]);
  // Particles show it as `Tail`: the dot streak reads as a tail, unlike the
  // ball's path trail. The id and setting key stay `Trail` for saved My
  // Panels and `?fx=`.
  const trail = fxToggle('Trail', card === 'ball' ? 'Trail' : 'Tail', 'FxTrail', notCrawler);
  const trailDetails = effectDetails('Trail', [
    fxRange(
      'fxTrailOpacity', 'Opacity', `${card === 'ball' ? 'trail' : 'tail'} opacity`,
      'FxTrailOpacity', FX_RANGES.trailOpacity, 0.05, formatPercent, fxOn('FxTrail'),
    ),
    fxRange(
      'fxTrailLength', 'Length', `${card === 'ball' ? 'trail' : 'tail'} length`,
      'FxTrailLength', FX_RANGES.trailLength, 0.05, formatPercent, fxOn('FxTrail'),
    ),
  ]);
  // `Afterglow`: the body leaves a glow along its real path that fades out
  // (a feedback buffer). Not `Glow`, which is the Particles speed colour.
  const afterglow = fxToggle('Afterglow', 'Afterglow', 'FxAfterglow', notCrawler);
  const afterglowDetails = effectDetails('Afterglow', [
    fxRange(
      'fxAfterglowStrength', 'Strength', 'afterglow strength', 'FxAfterglowStrength',
      FX_RANGES.afterglowStrength, 0.05, formatPercent, fxOn('FxAfterglow'),
    ),
    fxRange(
      'fxAfterglowLength', 'Length', 'afterglow length', 'FxAfterglowLength',
      FX_RANGES.afterglowLength, 0.05, formatPercent, fxOn('FxAfterglow'),
    ),
  ]);

  return {
    shape,
    effects: createEffectToggleRow([rays, trail, afterglow]),
    opacity,
    details: [shapeDetails, raysDetails, trailDetails, afterglowDetails],
  };
}
