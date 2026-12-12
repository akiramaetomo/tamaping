import { SETTING_RANGES } from '../../sim/settings';
import { spinSetPatch } from '../../sim/spinSet';
import {
  TORQUE_SLIDER_MAX,
  formatSpinDrive,
  formatTorque,
  sliderFromSpinDrive,
  sliderFromTorque,
  spinDriveFromSlider,
  spinDriveSliderMax,
  torqueFromSlider,
} from '../../sim/spinTurn';
import type { ControlDefinition } from '../controlRegistry';
import { createSettingsSubgroup } from '../controls';
import { actionControl, addSliderScale, rangeSetting, toggleSetting } from '../settingControls';
import {
  DAMPING_UI_MAX,
  dampingFromSlider,
  formatDamping,
  sliderFromDamping,
} from '../settingScales';
import type { CardContext } from './cardContext';

// The Spin card rows (spec `Proposed: a Spin tab`): every control that
// starts, keeps or uses a body's spin, in the order a spin lives: how it
// starts (`Spin by hand`, the motor), what keeps it (`Spin damping`), what
// it does (`Swerve`). `Ball` first, then `Dots`. The ids are the ones the
// rows had on the Ball and Particles cards, so My Panel picks carry over.
// Contact forces (`Wall friction`, `Friction`) stay on Interaction, the
// shape's `Turn` with the shape. `Spin set` heads the card: one press
// readies those scattered controls for spinning (`spinSet.ts`).
export function buildSpinCard(ctx: CardContext): HTMLElement[] {
  const el = (definition: ControlDefinition) => ctx.define(definition);

  const spinSet = el(actionControl({
    id: 'spin.set',
    card: 'spin',
    label: 'Spin set',
    panelLabel: 'Spin set',
    title: 'Ready spinning: Turn to Spin, Spin by hand on, Friction and Wall friction raised to at least 0.5',
    onClick: () => ctx.update(spinSetPatch(ctx.settings())),
    changesSettings: true,
  }));

  // `Spin damping`: how long the Ball keeps its spin (same scale as Damping).
  const ballSpinDamping = el(rangeSetting({
    id: 'ball.spin-damping',
    card: 'spin',
    label: 'Spin damping',
    panelLabel: 'Ball spin damping',
    min: 0,
    max: DAMPING_UI_MAX,
    step: 1,
    slider: () => sliderFromDamping(ctx.settings().ballSpinDamping),
    format: () => formatDamping(ctx.settings().ballSpinDamping),
    valueWidth: MOTOR_SPEED_VALUE_WIDTH,
    onInput: (value) => ctx.update({ ballSpinDamping: dampingFromSlider(value) }),
  }));
  // `Spin by hand`: a second finger turns the held Ball (`Spin & Flick`
  // with `Grip`). The id is the old `Spin grip` row's, so a My Panel pick of
  // it carries over.
  const ballSpinByHand = el(toggleSetting({
    id: 'ball.spin-grip',
    card: 'spin',
    label: 'Spin by hand',
    panelLabel: 'Ball spin by hand',
    read: () => ctx.settings().ballSpinByHand,
    onChange: (checked) => ctx.update({ ballSpinByHand: checked }),
  }));
  // `Motor`: connects the `Spin drive` motor; off, it is no load at all,
  // whatever the slider says.
  const ballSpinMotor = el(toggleSetting({
    id: 'ball.spin-motor',
    card: 'spin',
    label: 'Motor',
    panelLabel: 'Ball motor',
    read: () => ctx.settings().ballSpinMotor,
    onChange: (checked) => ctx.update({ ballSpinMotor: checked }),
  }));
  // `Motor speed` (the setting `ballSpinDrive`, `Spin drive` before
  // 2026-12-05): the motor's set speed (its voltage); L anticlockwise, R
  // clockwise; at 0 a connected motor brakes. A scale above the slider marks
  // L, 0 and R; the row greys out while `Motor` is off and keeps its value.
  const ballSpinDrive = el(rangeSetting({
    id: 'ball.spin-drive',
    card: 'spin',
    label: 'Motor speed',
    panelLabel: 'Ball motor speed',
    min: -spinDriveSliderMax(SETTING_RANGES.ballSpinDrive[1]),
    max: spinDriveSliderMax(SETTING_RANGES.ballSpinDrive[1]),
    step: 1,
    slider: () => sliderFromSpinDrive(ctx.settings().ballSpinDrive, SETTING_RANGES.ballSpinDrive[1]),
    format: () => formatSpinDrive(ctx.settings().ballSpinDrive),
    valueWidth: MOTOR_SPEED_VALUE_WIDTH,
    onInput: (value) => ctx.update({
      ballSpinDrive: spinDriveFromSlider(value, SETTING_RANGES.ballSpinDrive[1]),
    }),
    decorate: (control) => {
      addSliderScale(control.input, ['L', '0', 'R']);
    },
    enabled: () => ctx.settings().ballSpinMotor,
  }));
  // `Torque`: the motor's strength (its stall torque); `Spin drive` is its
  // voltage. Only how fast it gets there, how hard it brakes at 0 and how
  // much a load slows it.
  const ballSpinTorque = el(rangeSetting({
    id: 'ball.spin-torque',
    card: 'spin',
    label: 'Torque',
    panelLabel: 'Ball motor torque',
    min: 0,
    max: TORQUE_SLIDER_MAX,
    step: 1,
    slider: () => sliderFromTorque(ctx.settings().ballSpinTorque),
    format: () => formatTorque(ctx.settings().ballSpinTorque),
    valueWidth: MOTOR_SPEED_VALUE_WIDTH,
    onInput: (value) => ctx.update({ ballSpinTorque: torqueFromSlider(value) }),
    enabled: () => ctx.settings().ballSpinMotor,
  }));
  // `Swerve`: a spinning released Ball curves (clockwise curves right).
  const ballSwerve = el(toggleSetting({
    id: 'ball.swerve',
    card: 'spin',
    label: 'Swerve',
    panelLabel: 'Ball swerve',
    read: () => ctx.settings().ballSwerve,
    onChange: (checked) => ctx.update({ ballSwerve: checked }),
  }));
  const ballSwerveStrength = el(rangeSetting({
    id: 'ball.swerve-strength',
    card: 'spin',
    label: 'Strength',
    panelLabel: 'Ball swerve strength',
    min: SETTING_RANGES.ballSwerveStrength[0],
    max: SETTING_RANGES.ballSwerveStrength[1],
    step: 1,
    slider: () => ctx.settings().ballSwerveStrength,
    format: () => `${Math.round(ctx.settings().ballSwerveStrength)}`,
    valueWidth: MOTOR_SPEED_VALUE_WIDTH,
    onInput: (value) => ctx.update({ ballSwerveStrength: value }),
    enabled: () => ctx.settings().ballSwerve,
  }));
  // `Spin damping`: how long a dot keeps its spin (same scale as Damping).
  const particleSpinDamping = el(rangeSetting({
    id: 'particles.spin-damping',
    card: 'spin',
    label: 'Spin damping',
    panelLabel: 'Particle spin damping',
    min: 0,
    max: DAMPING_UI_MAX,
    step: 1,
    slider: () => sliderFromDamping(ctx.settings().particleSpinDamping),
    format: () => formatDamping(ctx.settings().particleSpinDamping),
    valueWidth: MOTOR_SPEED_VALUE_WIDTH,
    onInput: (value) => ctx.update({ particleSpinDamping: dampingFromSlider(value) }),
  }));

  return [
    spinSet,
    createSettingsSubgroup('Ball', [
      togglePair(ballSpinByHand, ballSpinMotor),
      ballSpinDrive,
      ballSpinTorque,
      ballSpinDamping,
      ballSwerve,
      ballSwerveStrength,
    ]),
    createSettingsSubgroup('Dots', [particleSpinDamping]),
  ];
}

// `1000 rpm`, the longest value text, on one line on a phone. Every slider
// of the card shares the column, so the sliders line up.
const MOTOR_SPEED_VALUE_WIDTH = '5.2em';

// `Spin by hand` and `Motor` side by side on one row, to save height.
function togglePair(first: HTMLElement, second: HTMLElement) {
  const pair = document.createElement('div');
  pair.className = 'hud__pair hud__pair--toggles';
  pair.append(first, second);
  return pair;
}
