// The hand: everything the fingers do to the Ball's spin, and the motor.
// Spec: `Proposed Ways to Spin the Ball (2026-12-03)`, and `The main app and
// Spin Lab` there; technique: `docs/tech/spinning-by-hand.md`.
//
// The physics world owns the Ball and the holding finger (the pointer); it
// asks the hand where the held Ball should go and lets it set the spin. The
// main app uses one way (`Spin by hand`: `Spin & Flick` with `Grip`); `Spin
// Lab` can choose every way. Screen coordinates: +y is down, so a positive
// angle or spin is clockwise.
//
// - `pivot`: the pressed point holds the Ball and it swings round it
//   (`spinGrip.ts`, the former `Spin grip`).
// - `spinFlick`: a second finger turns the held Ball about its centre; the
//   spin stays when it lifts, and the first finger throws.
// - `twist`: two fingers move the Ball by their midpoint and turn it by the
//   angle of the line between them.
// - `grip` turns the Ball with the finger (no slip); `rub` drags its surface
//   (with slip), so the spin approaches the finger's turning rate.
// - `Spin drive`: the toy motor (`spinDriveStep`), whatever the way.

import { captureSpinGrip, stepSpinGrip, type SpinGrip } from './spinGrip';
import {
  GRIP_RING_RADIUS,
  TurnTracker,
  gripAngvel,
  rubStep,
  spinDriveStep,
} from './spinTurn';

export type BallSpinInput = 'off' | 'pivot' | 'spinFlick' | 'twist';
export type BallTurnBy = 'grip' | 'rub';
export type HandSpinMode = { input: BallSpinInput; turnBy: BallTurnBy };

export const BALL_SPIN_INPUTS: readonly BallSpinInput[] = ['off', 'pivot', 'spinFlick', 'twist'];
export const BALL_TURN_BYS: readonly BallTurnBy[] = ['grip', 'rub'];

// The main app's `Spin by hand` toggle.
export function handModeFromSpinByHand(spinByHand: boolean): HandSpinMode {
  return { input: spinByHand ? 'spinFlick' : 'off', turnBy: 'grip' };
}

// The part of a Rapier rigid body the hand uses.
export type HandBody = {
  translation(): { x: number; y: number };
  rotation(): number;
  angvel(): number;
  setAngvel(angvel: number, wakeUp: boolean): void;
};

// What the hand needs to know of the Ball and the holding finger.
export type HandScene = {
  // null while there is no Ball (a `Touch` Ball before a touch).
  ball: HandBody | null;
  radius: number;
  // `Touch` Ball: it appears centred under the finger, never gripped
  // off-centre.
  touchBall: boolean;
  pointer: { active: boolean; x: number; y: number };
};

// A second finger turning the held Ball (`Spin & Flick`, `Twist`).
type BallTurn = {
  // The finger's angle (about the Ball's centre, or of the pair), unwrapped.
  tracker: TurnTracker;
  // Ball angle minus finger angle when it landed (`Grip` keeps it).
  angleOffset: number;
  // `Twist`: the pair's angle and the Ball's centre from their midpoint
  // when the finger landed.
  pairAngle: number;
  centreOffset: { x: number; y: number } | null;
};

export class BallHand {
  private modeValue: HandSpinMode = handModeFromSpinByHand(false);
  // `Pivot`: the held point while the pointer holds the Ball by it; null
  // when the Ball comes to the pointer.
  private grip: SpinGrip | null = null;
  // `Spin & Flick` and `Twist`: the second finger, the turn it makes, and a
  // second finger that landed outside the grip ring (ignored until it lifts).
  private turnPointer = { active: false, x: 0, y: 0 };
  private turn: BallTurn | null = null;
  private turnIgnored = false;
  // Where the held Ball's centre sits from the holding finger, after a
  // `Twist` finger lifted (no jump); null: the centre comes to the finger.
  private holdOffset: { x: number; y: number } | null = null;
  // The grip ring's least radius in world px (the app converts it from CSS
  // px), and the time the turn tracker counts in.
  private gripRingLeast = GRIP_RING_RADIUS;
  private spinTime = 0;

  get mode(): HandSpinMode {
    return this.modeValue;
  }

  // A turn under way keeps going; `Pivot`'s hold ends when it is no longer
  // the way.
  setMode(mode: HandSpinMode) {
    this.modeValue = { ...mode };
    if (mode.input !== 'pivot') {
      this.grip = null;
    }
  }

  // The grip ring's least radius in world px (from `GRIP_RING_RADIUS` CSS px).
  setGripRingRadius(radius: number) {
    this.gripRingLeast = radius;
  }

  private twoFinger() {
    return this.modeValue.input === 'spinFlick' || this.modeValue.input === 'twist';
  }

  private gripRingRadius(scene: HandScene) {
    return Math.max(scene.radius, this.gripRingLeast);
  }

  // The holding finger pressed or lifted (the world has the new pointer in
  // `scene`).
  pointerChanged(scene: HandScene, wasActive: boolean) {
    const { pointer, ball } = scene;
    if (!pointer.active) {
      this.grip = null;
      this.holdOffset = null;
      if (this.turn) {
        // `Spin & Flick`: the Ball is thrown with its spin; the second
        // finger does nothing more until it lifts.
        this.endTurn(scene);
        this.turnIgnored = this.turnPointer.active;
      }
    } else if (!wasActive && this.modeValue.input === 'pivot' && !scene.touchBall && ball) {
      const position = ball.translation();
      this.grip = captureSpinGrip(
        { x: position.x, y: position.y, angle: ball.rotation(), radius: scene.radius },
        pointer.x,
        pointer.y,
      );
    }
  }

  // The second finger (`Spin & Flick`, `Twist`). It turns the Ball only when
  // it lands inside the grip ring while the first finger holds the Ball.
  setTurnPointer(scene: HandScene, active: boolean, x: number, y: number) {
    const wasActive = this.turnPointer.active;
    this.turnPointer = { active, x, y };
    const { pointer, ball } = scene;
    if (!active) {
      this.turnIgnored = false;
      if (wasActive && this.turn) {
        this.endTurn(scene);
        // `Twist`: the first finger holds the Ball where it is now.
        if (pointer.active && ball && this.modeValue.input === 'twist') {
          const centre = ball.translation();
          this.holdOffset = { x: centre.x - pointer.x, y: centre.y - pointer.y };
        }
      }
      return;
    }
    if (wasActive || this.turnIgnored) {
      return;
    }
    if (!this.twoFinger() || !pointer.active || !ball) {
      this.turnIgnored = true;
      return;
    }
    const centre = ball.translation();
    if (Math.hypot(x - centre.x, y - centre.y) > this.gripRingRadius(scene)) {
      this.turnIgnored = true;
      return;
    }
    const angle = this.turnAngle(scene);
    const twist = this.modeValue.input === 'twist';
    this.turn = {
      tracker: new TurnTracker(this.spinTime, angle),
      angleOffset: ball.rotation() - angle,
      pairAngle: angle,
      centreOffset: twist
        ? { x: centre.x - (pointer.x + x) / 2, y: centre.y - (pointer.y + y) / 2 }
        : null,
    };
    this.holdOffset = null;
  }

  // `Twist`: the first finger lifts while a turning second finger stays; the
  // second finger now holds the Ball where it is (no jump). Returns where the
  // holding finger now is, or null when there is nothing to hand over (the
  // first finger then simply lets go).
  handOverTurnPointer(scene: HandScene): { x: number; y: number } | null {
    const { pointer, ball } = scene;
    if (!this.turn || this.modeValue.input !== 'twist' || scene.touchBall || !pointer.active || !ball) {
      return null;
    }
    this.endTurn(scene);
    const centre = ball.translation();
    const holder = { x: this.turnPointer.x, y: this.turnPointer.y };
    this.holdOffset = { x: centre.x - holder.x, y: centre.y - holder.y };
    this.turnPointer = { active: false, x: 0, y: 0 };
    this.turnIgnored = false;
    return holder;
  }

  // The finger's angle: about the Ball's centre (`Spin & Flick`), or of the
  // line from the first finger to the second (`Twist`).
  private turnAngle(scene: HandScene) {
    const { pointer } = scene;
    if (this.modeValue.input === 'twist') {
      return Math.atan2(this.turnPointer.y - pointer.y, this.turnPointer.x - pointer.x);
    }
    const centre = scene.ball?.translation() ?? { x: 0, y: 0 };
    return Math.atan2(this.turnPointer.y - centre.y, this.turnPointer.x - centre.x);
  }

  // The turning finger lifts (or the holding one does): `Grip` leaves the
  // Ball with the finger's recent turning rate; `Rub` leaves it as it is.
  private endTurn(scene: HandScene) {
    const turn = this.turn;
    this.turn = null;
    if (turn && this.modeValue.turnBy === 'grip' && scene.ball) {
      scene.ball.setAngvel(turn.tracker.rate(), true);
    }
  }

  // First in each step: the clock, and the turning finger's new angle.
  track(scene: HandScene, dt: number) {
    this.spinTime += dt;
    if (this.turn) {
      this.turn.tracker.push(this.spinTime, this.turnAngle(scene));
    }
  }

  // Where the held Ball's centre goes this step (the world then moves it
  // there). `Pivot` also sets the spin here: the Ball swings round the held
  // point.
  holdGoal(scene: HandScene, dt: number): { x: number; y: number } {
    const { pointer, ball } = scene;
    let goalX = pointer.x;
    let goalY = pointer.y;
    const turn = this.turn;
    if (turn?.centreOffset) {
      // `Twist`: the centre follows the fingers' midpoint; with `Grip` the
      // offset turns with the pair, as in a firm two-finger hold.
      const turned = this.modeValue.turnBy === 'grip' ? turn.tracker.angle - turn.pairAngle : 0;
      const cos = Math.cos(turned);
      const sin = Math.sin(turned);
      const offset = turn.centreOffset;
      goalX = (pointer.x + this.turnPointer.x) / 2 + offset.x * cos - offset.y * sin;
      goalY = (pointer.y + this.turnPointer.y) / 2 + offset.x * sin + offset.y * cos;
    } else if (this.holdOffset) {
      goalX += this.holdOffset.x;
      goalY += this.holdOffset.y;
    }
    if (this.grip && ball) {
      // The held point follows the pointer; the Ball swings around it.
      const held = stepSpinGrip(
        this.grip,
        { angle: ball.rotation(), angvel: ball.angvel(), radius: scene.radius },
        pointer.x,
        pointer.y,
        Math.max(dt, 0.001),
      );
      ball.setAngvel(held.angvel, true);
      goalX = held.centreX;
      goalY = held.centreY;
    }
    return { x: goalX, y: goalY };
  }

  // After the hold: `Spin drive` (the toy motor; `null` when `Motor` is off
  // and it is no load), then the turning finger. `Grip` comes last and wins:
  // the Ball turns with the finger.
  applySpin(scene: HandScene, drive: number | null, dt: number, driveSeconds?: number) {
    const ball = scene.ball;
    if (!ball) {
      return;
    }
    if (drive !== null) {
      ball.setAngvel(spinDriveStep(ball.angvel(), drive, dt, driveSeconds), true);
    }
    const turn = this.turn;
    if (!turn) {
      return;
    }
    if (this.modeValue.turnBy === 'grip') {
      ball.setAngvel(gripAngvel(ball.rotation(), turn.tracker.angle + turn.angleOffset, turn.tracker.rate()), true);
    } else {
      ball.setAngvel(rubStep(ball.angvel(), turn.tracker.rate(), dt), true);
    }
  }

  // Whether a second finger turns the Ball now (`Grip` or `Rub`).
  turning(): boolean {
    return this.turn !== null;
  }

  // Whether a second finger turns the Ball with `Grip` now: the finger then
  // wins over a wall the Ball is pressed on.
  turningByGrip(): boolean {
    return this.turn !== null && this.modeValue.turnBy === 'grip';
  }

  // The grip ring round a held Ball, while a two-finger way is on.
  ring(scene: HandScene): { radius: number; turning: boolean } | undefined {
    if (!this.twoFinger() || !scene.pointer.active || !scene.ball) {
      return undefined;
    }
    return { radius: this.gripRingRadius(scene), turning: this.turn !== null };
  }
}
