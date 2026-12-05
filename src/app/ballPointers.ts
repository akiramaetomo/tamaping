// The fingers on the canvas, for the main app and `Spin Lab`: the holding
// finger and a second finger (`Spin & Flick`, `Twist`); the physics world
// (its hand, `sim/ballHand.ts`) decides whether the second one turns the
// Ball. A third finger is ignored.

import { GRIP_RING_RADIUS } from '../sim/spinTurn';

export type PointerState = {
  active: boolean;
  pointerId: number | null;
  x: number;
  y: number;
};

// The part of the physics world the fingers drive.
export type PointerWorld = {
  setPointer(active: boolean, x: number, y: number): void;
  setGripRingRadius(radius: number): void;
  setTurnPointer(active: boolean, x: number, y: number): void;
  handOverTurnPointer(): boolean;
};

export class BallPointers {
  readonly pointer: PointerState = { active: false, pointerId: null, x: 0, y: 0 };
  readonly turnPointer: PointerState = { active: false, pointerId: null, x: 0, y: 0 };
  // World px per CSS px, from the last pointer event (for the grip ring).
  private worldPerCssPx = 1;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    // World px per CSS px on each axis, for the canvas's box on the page
    // (the renderer's size and the View scale).
    private readonly worldScale: (rect: DOMRect) => { x: number; y: number },
    // The world, for the `Twist` hand-over when the holding finger lifts.
    private readonly world: () => PointerWorld | null,
  ) {}

  // A finger lands: the first holds, the second may turn; others are ignored.
  down(event: PointerEvent) {
    const pointer = !this.pointer.active
      ? this.pointer
      : !this.turnPointer.active
        ? this.turnPointer
        : null;
    if (!pointer) {
      return;
    }
    this.canvas.setPointerCapture(event.pointerId);
    pointer.active = true;
    pointer.pointerId = event.pointerId;
    this.setFromEvent(event, pointer);
  }

  move(event: PointerEvent) {
    if (this.pointer.pointerId === event.pointerId) {
      this.setFromEvent(event, this.pointer);
    } else if (this.turnPointer.pointerId === event.pointerId) {
      this.setFromEvent(event, this.turnPointer);
    }
  }

  // A finger lifts (or is cancelled).
  up(event: PointerEvent) {
    if (this.turnPointer.pointerId === event.pointerId) {
      this.setFromEvent(event, this.turnPointer);
      this.turnPointer.active = false;
      this.turnPointer.pointerId = null;
      return;
    }
    if (this.pointer.pointerId !== event.pointerId) {
      return;
    }

    // `Twist`: a turning second finger takes over the hold.
    if (this.turnPointer.active && this.world()?.handOverTurnPointer()) {
      this.pointer.pointerId = this.turnPointer.pointerId;
      this.pointer.x = this.turnPointer.x;
      this.pointer.y = this.turnPointer.y;
      this.turnPointer.active = false;
      this.turnPointer.pointerId = null;
      return;
    }
    this.setFromEvent(event, this.pointer);
    this.pointer.active = false;
    this.pointer.pointerId = null;
  }

  // Each frame, before the steps: the fingers as they are now.
  feed(world: PointerWorld) {
    world.setPointer(this.pointer.active, this.pointer.x, this.pointer.y);
    world.setGripRingRadius(GRIP_RING_RADIUS * this.worldPerCssPx);
    world.setTurnPointer(this.turnPointer.active, this.turnPointer.x, this.turnPointer.y);
  }

  // A scene reset: every finger lets go.
  releaseAll(world: PointerWorld) {
    for (const pointer of [this.pointer, this.turnPointer]) {
      const pointerId = pointer.pointerId;
      if (pointerId !== null && this.canvas.hasPointerCapture(pointerId)) {
        this.canvas.releasePointerCapture(pointerId);
      }
      pointer.active = false;
      pointer.pointerId = null;
    }
    world.setPointer(false, this.pointer.x, this.pointer.y);
    world.setTurnPointer(false, 0, 0);
  }

  private setFromEvent(event: PointerEvent, pointer: PointerState) {
    const rect = this.canvas.getBoundingClientRect();
    const scale = this.worldScale(rect);
    pointer.x = (event.clientX - rect.left) * scale.x;
    pointer.y = (event.clientY - rect.top) * scale.y;
    this.worldPerCssPx = scale.x;
  }
}
