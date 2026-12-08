// `Spin Lab`: a page for studying the ways to spin the Ball by hand. The
// same physics world, hand, renderer, sound and fingers as the main app, in
// a small scene with one bar of choices. What is decided here comes to the
// main app as a proposal. Spec: `The main app and Spin Lab` in `Proposed
// Ways to Spin the Ball (2026-12-03)`.

import { AudioEngine } from '../audio/audioEngine';
import { loadAudioOutput } from '../audio/stereoOutput';
import {
  MARKS_SLIDER_MAX,
  MIX_SLIDER_MAX,
  PITCH_RATIO_SLIDER_MAX,
  SPIN_SOUND_CHOICES,
  SPIN_SOUND_MARKS,
  marksFromSlider,
  sliderFromMarks,
  spinSoundChoiceForMarks,
  type NamedSpinSound,
  formatPitchRatio,
  pitchRatioFromSlider,
  sliderFromPitchRatio,
  spinSoundLevelText,
  spinSoundLine,
  type SpinSoundChoice,
  type SpinSoundTuning,
} from '../audio/spinSound';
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
  pluckModeFromParams,
} from '../audio/spinRetrigger';
import { BallPointers } from '../app/ballPointers';
import { buildInfoLines, currentBuildInfo } from '../app/buildInfo';
import { frameLoopErrorLines, spinInputLines, withFrameLoopError } from '../app/debugPanel';
import { applyRendererSettings } from '../app/rendererSettings';
import { addSliderScale } from '../app/settingControls';
import { FIXED_STEP_SECONDS, FixedStepClock } from '../app/stepClock';
import { PixiRenderer } from '../render/pixiRenderer';
import type { BallSpinInput, BallTurnBy } from '../sim/ballHand';
import { impactPan } from '../sim/impactPan';
import { DotpingPhysicsWorld, type ImpactEvent } from '../sim/physicsWorld';
import type { AudioWaveform, DotpingSettings } from '../sim/settings';
import {
  TORQUE_SLIDER_MAX,
  formatSpinDrive,
  formatTorque,
  sliderFromSpinDrive,
  sliderFromTorque,
  spinDriveFromSlider,
  spinDriveSliderMax,
  torqueFromSlider,
} from '../sim/spinTurn';
import {
  PRESS_STRENGTHS,
  formatPressStrength,
  pressStrengthFromSlider,
  sliderFromPressStrength,
} from '../sim/wallFriction';
import {
  LAB_DOTS_MAX,
  LAB_RADII,
  LAB_SPIN_DAMPINGS,
  LAB_SPIN_DRIVE_MAX,
  LAB_WEIGHTS,
  labBallLine,
  labDifferenceLine,
  labChoiceFromUrl,
  labSettings,
  wallPressLine,
  type LabChoice,
} from './labSettings';

type RapierModule = any;

const INPUT_CHOICES: readonly [BallSpinInput, string][] = [
  ['off', 'Off'],
  ['pivot', 'Pivot'],
  ['spinFlick', 'Spin & Flick'],
  ['twist', 'Twist'],
];
const WAVE_CHOICES: readonly [AudioWaveform, string][] = [
  ['sine', 'Sine'],
  ['triangle', 'Triangle'],
  ['square', 'Square'],
  ['sawtooth', 'Sawtooth'],
];
const SPIN_SOUND_NAMES: Record<SpinSoundChoice, string> = {
  off: 'Off',
  hum: 'Hum · N 60',
  whirr: 'Whirr · N 120',
  whistle: 'Whistle · N 360',
  custom: 'Custom',
};
const TURN_CHOICES: readonly [BallTurnBy, string][] = [
  ['grip', 'Grip'],
  ['rub', 'Rub'],
];

export class SpinLabApp {
  private readonly audio = new AudioEngine();
  private readonly clock = new FixedStepClock('adaptive');
  private renderer: PixiRenderer | null = null;
  private physics: DotpingPhysicsWorld | null = null;
  private pointers: BallPointers | null = null;
  private choice: LabChoice;
  private settings: DotpingSettings;
  private frameHandle = 0;
  private lastTime = 0;
  private fps = 60;
  private overlayEl: HTMLDivElement | null = null;
  private lastOverlayText = '';
  private paused = false;
  private barEl: HTMLDivElement | null = null;
  private syncBar = () => {};
  // The tone row (`Wave 1`, `Wave 2`, `Pitch ratio`, `Mix`) is folded away
  // until `Tone` opens it, so the bar stays small on a phone.
  private panelEl: HTMLDivElement | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly rapier: RapierModule,
  ) {
    this.choice = labChoiceFromUrl(window.location.search);
    this.settings = labSettings(this.choice);
    // `?pluck=rate`: 0.5.0's plucks, to compare (as in the main app).
    this.audio.pluckMode = pluckModeFromParams(new URLSearchParams(window.location.search));
  }

  async start() {
    // `Output` is a preference of this device, set in the main app.
    this.audio.setOutput(loadAudioOutput());
    this.audio.setTuning(this.settings);
    this.audio.setEnabled(this.settings.soundEnabled);
    const renderer = new PixiRenderer(this.root, this.settings.rayDrawing, this.settings.canvasAntialias);
    await renderer.init();
    this.renderer = renderer;
    applyRendererSettings(renderer, this.settings, false);

    this.buildBar();
    // 1:1: the world is the screen above the bar, in CSS px, so the Ball
    // and the bottom wall stay in sight.
    const field = this.fieldSize();
    const physics = new DotpingPhysicsWorld(this.rapier, field.width, field.height, this.settings);
    physics.setHandSpinMode(this.choice.mode);
    this.physics = physics;
    this.attachEvents();
    this.lastTime = performance.now();
    this.frameHandle = requestAnimationFrame(this.tick);
  }

  private fieldSize() {
    const renderer = this.renderer!;
    const barHeight = this.barEl?.getBoundingClientRect().height ?? 0;
    // The panel stands on the bar.
    document.documentElement.style.setProperty('--lab-bar-height', `${barHeight}px`);
    return { width: renderer.width, height: Math.max(renderer.height - barHeight, 200) };
  }

  private updateSpinSound(patch: Partial<SpinSoundTuning>) {
    this.update({ spinSound: { ...this.choice.spinSound, ...patch } });
  }

  private update(patch: Partial<LabChoice>) {
    this.choice = { ...this.choice, ...patch };
    this.settings = labSettings(this.choice);
    this.audio.setEnabled(this.settings.soundEnabled);
    const physics = this.physics;
    if (physics) {
      physics.setHandSpinMode(this.choice.mode);
      physics.updateSettings(this.settings);
    }
    this.syncBar();
  }

  // The field follows the bar's height (the tone row opening or closing).
  private relayout() {
    const field = this.fieldSize();
    this.physics?.resize(field.width, field.height, false);
  }

  private reset() {
    const physics = this.physics;
    if (!physics) {
      return;
    }
    physics.reset();
    this.pointers?.releaseAll(physics);
    this.clock.reset();
    this.lastTime = performance.now();
    // Reset also restarts a loop that stopped on an error.
    if (this.paused) {
      this.paused = false;
      this.frameHandle = requestAnimationFrame(this.tick);
    }
  }

  private readonly tick = (time: number) => {
    this.frameHandle = 0;
    const renderer = this.renderer;
    const physics = this.physics;
    if (!renderer || !physics) {
      return;
    }
    const deltaSeconds = Math.max((time - this.lastTime) / 1000, 0);
    this.lastTime = time;
    if (deltaSeconds > 0) {
      this.fps += (1 / deltaSeconds - this.fps) * 0.05;
    }

    try {
      this.pointers?.feed(physics);
      let impacts: ImpactEvent[] = [];
      const steps = this.clock.advance(deltaSeconds);
      for (let step = 0; step < steps; step += 1) {
        const startedAt = performance.now();
        // Sound takes the last step's collisions, as in the main app.
        impacts = physics.step(FIXED_STEP_SECONDS).impacts;
        this.clock.recordStepCost(performance.now() - startedAt);
      }
      const snapshot = physics.snapshot();
      renderer.render(snapshot);
      this.audio.playImpacts(impacts);
      this.audio.playSpin(
        physics.overlayBallSpin, this.choice.spinSound, impactPan(snapshot.controlBall.x, snapshot.width),
        snapshot.controlBall.angle);
      this.updateOverlay();
    } catch (error) {
      this.pauseLoop(error);
      return;
    }
    this.frameHandle = requestAnimationFrame(this.tick);
  };

  // As in the main app: the loop stops, and the overlay keeps its last text
  // with the error under the build lines. Nothing here asks Rapier.
  private pauseLoop(error: unknown) {
    console.error('Spin Lab frame loop paused', error);
    this.paused = true;
    this.clock.reset();
    if (this.overlayEl) {
      this.overlayEl.textContent = withFrameLoopError(
        this.lastOverlayText || 'spin lab',
        frameLoopErrorLines(error, performance.now() / 1000),
      );
    }
  }

  // What is on screen: the page, the build (`What Is Running`), the way and
  // the spin, the scene's switches.
  private updateOverlay() {
    const physics = this.physics;
    if (!this.overlayEl || !physics) {
      return;
    }
    const version = (this.rapier as { version?: () => string }).version?.() ?? '';
    const mode = physics.handSpinMode;
    const spin = spinInputLines({
      input: mode.input,
      turnBy: mode.turnBy,
      motor: this.settings.ballSpinMotor,
      drive: this.settings.ballSpinDrive,
      torque: this.settings.ballSpinTorque,
      ballSpin: physics.overlayBallSpin,
    });
    this.lastOverlayText = [
      'spin lab',
      ...buildInfoLines(currentBuildInfo(), version, window.location.search, window.isSecureContext),
      ...(spin.length > 0 ? spin : ['spin_input=off', `ball_spin=${physics.overlayBallSpin.toFixed(1)}`]),
      `dots=${physics.particleCount} swerve=${this.choice.swerve ? 'on' : 'off'} wall_friction=${this.settings.wallFriction.toFixed(2)}`,
      wallPressLine(this.settings.wallPress, physics.wallPress, this.settings.wallPressStrength,
        this.settings.wallFriction * this.settings.controlBallFriction),
      labBallLine(this.choice),
      labDifferenceLine(this.choice),
      ...(this.renderer?.ballSkinLabel ? [`ball_skin=${this.renderer.ballSkinLabel}`] : []),
      `sound=${this.choice.sound ? 'on' : 'off'} audio=${this.audio.contextState} voices=${this.audio.activeVoiceCount}`,
      `${spinSoundLine(this.choice.spinSound, physics.overlayBallSpin, this.audio.retrigger, this.audio.pluckMode)} ${spinSoundLevelText(this.audio.spinLevel, this.audio.spinPan)}`,
      `fps=${Math.round(this.fps)}`,
    ].join('\n');
    this.overlayEl.textContent = this.lastOverlayText;
  }

  private attachEvents() {
    const renderer = this.renderer!;
    const canvas = renderer.canvas;
    const pointers = new BallPointers(
      canvas,
      (rect) => ({ x: renderer.width / rect.width, y: renderer.height / rect.height }),
      () => this.physics,
    );
    this.pointers = pointers;
    // As in the main app: no frames run while hidden, so the spin sound
    // would hold its tone.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.audio.stopSpin();
      }
    });
    canvas.addEventListener('pointerdown', (event) => {
      this.audio.unlock();
      pointers.down(event);
    });
    canvas.addEventListener('pointermove', (event) => pointers.move(event));
    // Touch pointerdown does not grant user activation; touch pointerup does.
    canvas.addEventListener('pointerup', (event) => {
      this.audio.unlock();
      pointers.up(event);
    });
    canvas.addEventListener('pointercancel', (event) => pointers.up(event));
    // iPadOS shows its text loupe on long press even with user-select: none.
    canvas.addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });
    const unlockFromPage = () => this.audio.unlock();
    for (const type of ['pointerup', 'click', 'keydown']) {
      document.addEventListener(type, unlockFromPage, { capture: true });
    }
    window.addEventListener('resize', () => {
      renderer.resize();
      this.relayout();
    });
  }

  // The bar at the bottom holds what is used while playing, with large
  // targets; the rest is in `Settings`, a panel (a side panel on PC and iPad,
  // a sheet over the field on a phone) that closes with its own button,
  // since a touch on the field holds the Ball. Spec `Proposed: Spin Lab as
  // a comfortable bench, and Spin damping as a torque`, B to D.
  private buildBar() {
    const overlay = document.createElement('div');
    overlay.className = 'lab-overlay';
    this.overlayEl = overlay;

    const bar = document.createElement('div');
    bar.className = 'lab-bar';
    this.barEl = bar;

    const input = labSelect('Spin input', INPUT_CHOICES, (value) =>
      this.update({ mode: { ...this.choice.mode, input: value as BallSpinInput } }));
    const turnBy = labSelect('Turn by', TURN_CHOICES, (value) =>
      this.update({ mode: { ...this.choice.mode, turnBy: value as BallTurnBy } }));
    const dots = labSelect(
      'Dots',
      Array.from({ length: LAB_DOTS_MAX + 1 }, (_, count) => [String(count), String(count)] as [string, string]),
      (value) => this.update({ dots: Number(value) }),
    );

    const drive = document.createElement('label');
    drive.className = 'lab-field lab-field--wide lab-drive';
    const driveName = document.createElement('span');
    // The main app's name since 2026-12-05 (`Spin drive` before).
    driveName.textContent = 'Motor speed';
    const driveValue = document.createElement('output');
    const driveInput = document.createElement('input');
    driveInput.type = 'range';
    driveInput.min = String(-spinDriveSliderMax(LAB_SPIN_DRIVE_MAX));
    driveInput.max = String(spinDriveSliderMax(LAB_SPIN_DRIVE_MAX));
    driveInput.step = '1';
    driveInput.addEventListener('input', () => this.update({
      drive: spinDriveFromSlider(Number(driveInput.value), LAB_SPIN_DRIVE_MAX),
    }));
    drive.append(driveName, driveInput, driveValue);
    // The side is told by the marks, as in the main app (the value text has
    // no `L`/`R` since 2026-12-05).
    addSliderScale(driveInput, ['L', '0', 'R']);
    const torque = labSlider('Torque', TORQUE_SLIDER_MAX, (step) =>
      this.update({ torque: torqueFromSlider(step) }));
    // How hard the finger presses a held Ball on a wall (spec `Follow-up
    // proposed: tune the press strength in Spin Lab`).
    const pressStrength = labSlider('Press strength', PRESS_STRENGTHS.length - 1, (step) =>
      this.update({ pressStrength: pressStrengthFromSlider(step) }));

    const spinSound = labSelect(
      'Spin sound',
      SPIN_SOUND_CHOICES.map((choice) => [choice, SPIN_SOUND_NAMES[choice]] as [string, string]),
      (value) => {
        const choice = value as SpinSoundChoice;
        // A named choice brings its N; `Custom` and `Off` keep the slider's.
        this.updateSpinSound(choice in SPIN_SOUND_MARKS
          ? { choice, marks: SPIN_SOUND_MARKS[choice as NamedSpinSound] }
          : { choice });
      },
    );
    const weight = labSelect(
      'Weight',
      LAB_WEIGHTS.map((value) => [String(value), String(value)] as [string, string]),
      (value) => this.update({ weight: Number(value) }),
    );
    const size = labSelect(
      'Size',
      LAB_RADII.map((value) => [String(value), `radius ${value}`] as [string, string]),
      (value) => this.update({ radius: Number(value) }),
    );
    const damping = labSelect(
      'Spin damping',
      LAB_SPIN_DAMPINGS.map((value) => [String(value), String(value)] as [string, string]),
      (value) => this.update({ spinDamping: Number(value) }),
    );
    const wave1 = labSelect('Wave 1', WAVE_CHOICES, (value) =>
      this.updateSpinSound({ wave1: value as AudioWaveform }));
    const wave2 = labSelect('Wave 2', WAVE_CHOICES, (value) =>
      this.updateSpinSound({ wave2: value as AudioWaveform }));
    const marks = labSlider('N', MARKS_SLIDER_MAX, (step) => {
      const value = marksFromSlider(step);
      // While `Off` it stays off; otherwise the choice names the new N.
      const off = this.choice.spinSound.choice === 'off';
      this.updateSpinSound({ marks: value, choice: off ? 'off' : spinSoundChoiceForMarks(value) });
    });
    const ratio = labSlider('Pitch ratio', PITCH_RATIO_SLIDER_MAX, (step) =>
      this.updateSpinSound({ ratio: pitchRatioFromSlider(step) }));
    const mix = labSlider('Mix', MIX_SLIDER_MAX, (step) =>
      this.updateSpinSound({ mix: step / MIX_SLIDER_MAX }));
    // `Retrigger` (spec `Proposed: retrigger the spin sound`).
    const retrigger = labToggle('Retrigger', () =>
      this.updateSpinSound({ retrigger: !this.choice.spinSound.retrigger }));
    const pegs = labSlider('Pegs', PEGS_SLIDER_MAX, (step) =>
      this.updateSpinSound({ pegs: pegsFromSlider(step) }));
    const attack = labSlider('Attack', ATTACK_SLIDER_MAX, (step) =>
      this.updateSpinSound({ attackMs: attackFromSlider(step) }));
    const release = labSlider('Release', RELEASE_SLIDER_MAX, (step) =>
      this.updateSpinSound({ releaseMs: releaseFromSlider(step) }));

    const motor = labToggle('Motor', () => this.update({ motor: !this.choice.motor }));
    const swerve = labToggle('Swerve', () => this.update({ swerve: !this.choice.swerve }));
    const wall = labToggle('Wall friction', () => this.update({ wallFriction: !this.choice.wallFriction }));
    const sound = labToggle('Sound', () => this.update({ sound: !this.choice.sound }));
    const reset = labButton('Reset', () => this.reset());

    // The panel.
    const panel = document.createElement('div');
    panel.className = 'lab-panel';
    panel.hidden = true;
    const head = document.createElement('div');
    head.className = 'lab-panel__head';
    const title = document.createElement('span');
    title.textContent = 'Settings';
    const close = labButton('Close', () => this.setPanelOpen(false));
    head.append(title, close);
    const group = (name: string, ...items: HTMLElement[]) => {
      const section = document.createElement('section');
      section.className = 'lab-group';
      const heading = document.createElement('h2');
      heading.textContent = name;
      const row = document.createElement('div');
      row.className = 'lab-group__items';
      row.append(...items);
      section.append(heading, row);
      return section;
    };
    panel.append(
      head,
      group('Hand', input.wrap, turnBy.wrap, pressStrength.wrap),
      group('Ball', size.wrap, damping.wrap, torque.wrap),
      group('Field', dots.wrap, swerve, wall),
      group('Sound', sound, spinSound.wrap, marks.wrap, wave1.wrap, wave2.wrap, ratio.wrap, mix.wrap),
      group('Retrigger', retrigger, pegs.wrap, attack.wrap, release.wrap),
    );
    this.panelEl = panel;
    const settings = labToggle('Settings', () => this.setPanelOpen(panel.hidden));

    bar.append(motor, drive, weight.wrap, reset, settings);
    this.root.append(overlay, panel, bar);

    this.syncBar = () => {
      const choice = this.choice;
      input.select.value = choice.mode.input;
      turnBy.select.value = choice.mode.turnBy;
      // `Turn by` acts only in the two-finger ways.
      const twoFinger = choice.mode.input === 'spinFlick' || choice.mode.input === 'twist';
      turnBy.select.disabled = !twoFinger;
      turnBy.wrap.classList.toggle('is-disabled', !twoFinger);
      dots.select.value = String(choice.dots);
      driveInput.value = String(sliderFromSpinDrive(choice.drive, LAB_SPIN_DRIVE_MAX));
      driveValue.textContent = `${choice.motor ? '' : 'off · '}${formatSpinDrive(choice.drive)}`;
      torque.input.value = String(sliderFromTorque(choice.torque));
      torque.output.textContent = formatTorque(choice.torque);
      torque.wrap.classList.toggle('is-disabled', !choice.motor);
      pressStrength.input.value = String(sliderFromPressStrength(choice.pressStrength));
      pressStrength.output.textContent = formatPressStrength(choice.pressStrength);
      // The press grips only through `Wall friction`.
      pressStrength.wrap.classList.toggle('is-disabled', !choice.wallFriction || choice.wallPress === 'off');
      motor.setAttribute('aria-pressed', String(choice.motor));
      swerve.setAttribute('aria-pressed', String(choice.swerve));
      wall.setAttribute('aria-pressed', String(choice.wallFriction));
      sound.setAttribute('aria-pressed', String(choice.sound));
      settings.setAttribute('aria-pressed', String(!panel.hidden));
      const tuning = choice.spinSound;
      spinSound.select.value = tuning.choice;
      weight.select.value = String(choice.weight);
      size.select.value = String(choice.radius);
      damping.select.value = String(choice.spinDamping);
      marks.input.value = String(sliderFromMarks(tuning.marks));
      marks.output.textContent = `${tuning.marks} / turn`;
      wave1.select.value = tuning.wave1;
      wave2.select.value = tuning.wave2;
      ratio.input.value = String(sliderFromPitchRatio(tuning.ratio));
      ratio.output.textContent = formatPitchRatio(tuning.ratio);
      mix.input.value = String(Math.round(tuning.mix * MIX_SLIDER_MAX));
      mix.output.textContent = tuning.mix.toFixed(2);
      retrigger.setAttribute('aria-pressed', String(tuning.retrigger));
      pegs.input.value = String(sliderFromPegs(tuning.pegs));
      pegs.output.textContent = formatPegs(tuning.pegs);
      attack.input.value = String(sliderFromAttack(tuning.attackMs));
      attack.output.textContent = formatMs(tuning.attackMs);
      release.input.value = String(sliderFromRelease(tuning.releaseMs));
      release.output.textContent = formatMs(tuning.releaseMs);
      for (const item of [pegs, attack, release]) {
        item.wrap.classList.toggle('is-disabled', !tuning.retrigger);
      }
    };
    this.syncBar();
  }

  private setPanelOpen(open: boolean) {
    if (this.panelEl) {
      this.panelEl.hidden = !open;
    }
    this.syncBar();
  }
}

function labButton(name: string, onClick: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'lab-button';
  button.textContent = name;
  button.addEventListener('click', onClick);
  return button;
}

function labSelect(
  name: string,
  choices: readonly (readonly [string, string])[],
  onChange: (value: string) => void,
) {
  const wrap = document.createElement('label');
  wrap.className = 'lab-field';
  const label = document.createElement('span');
  label.textContent = name;
  const select = document.createElement('select');
  for (const [value, text] of choices) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    select.append(option);
  }
  select.addEventListener('change', () => onChange(select.value));
  wrap.append(label, select);
  return { wrap, select };
}

function labSlider(name: string, max: number, onInput: (step: number) => void) {
  const wrap = document.createElement('label');
  wrap.className = 'lab-field lab-field--wide';
  const label = document.createElement('span');
  label.textContent = name;
  const input = document.createElement('input');
  input.type = 'range';
  input.min = '0';
  input.max = String(max);
  input.step = '1';
  const output = document.createElement('output');
  input.addEventListener('input', () => onInput(Number(input.value)));
  wrap.append(label, input, output);
  return { wrap, input, output };
}

function labToggle(name: string, onToggle: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'lab-button lab-toggle';
  button.textContent = name;
  button.addEventListener('click', onToggle);
  return button;
}
