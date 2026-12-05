// `Pivot` (in `Spin Lab`; the main app's `Spin grip` until 2026-12-03): the
// point where the finger presses the Ball is the point it holds. The Ball swings around that point like a plate on a stick, and
// keeps its spin when released. Spec: `Proposed Spinning the Ball and Swerve
// (2026-11-29)`; technique: `docs/tech/spin-and-curve-in-2d.md`.
//
// Model: a solid disc (radius R, I = m R^2 / 2 about its centre, as Rapier
// uses) on a frictionless pivot P that the finger moves; top view, no
// gravity. With r the vector from the pivot to the centre (length d), a
// change of the pivot's velocity dv_P changes the spin by
//   d(omega) = -(r x dv_P) / (R^2 / 2 + d^2),
// the impulse form of the pivot equation I_P alpha = -m (r x a_P) with
// I_P = m R^2 / 2 + m d^2. Mass cancels, so Weight does not change the spin.
// Holding the centre (d = 0) gives no spin and the hold of a Ball without
// `Pivot`.

// How far beyond the rim (world px) a press still grips the Ball. Such a
// press grips the nearest point of the rim.
export const SPIN_GRIP_MARGIN = 8;

export type SpinGrip = {
  // The held point, from the Ball's centre, in the Ball's own turning frame.
  localX: number;
  localY: number;
  // The pivot (the finger) at the previous step and its velocity then.
  pivotX: number;
  pivotY: number;
  pivotVx: number;
  pivotVy: number;
};

// The grip for a press at (px, py), or null when the press is away from the
// Ball (the Ball then comes to the finger as before).
export function captureSpinGrip(
  ball: { x: number; y: number; angle: number; radius: number },
  px: number,
  py: number,
): SpinGrip | null {
  let dx = px - ball.x;
  let dy = py - ball.y;
  const distance = Math.hypot(dx, dy);
  if (distance > ball.radius + SPIN_GRIP_MARGIN) {
    return null;
  }
  if (distance > ball.radius) {
    dx *= ball.radius / distance;
    dy *= ball.radius / distance;
  }
  const cos = Math.cos(ball.angle);
  const sin = Math.sin(ball.angle);
  return {
    localX: dx * cos + dy * sin,
    localY: -dx * sin + dy * cos,
    pivotX: px,
    pivotY: py,
    pivotVx: 0,
    pivotVy: 0,
  };
}

// One step of a held Ball: the pivot moves to (px, py). Returns the spin after
// the step and where the centre should be at the end of it. Updates the
// grip's pivot history.
export function stepSpinGrip(
  grip: SpinGrip,
  ball: { angle: number; angvel: number; radius: number },
  px: number,
  py: number,
  dt: number,
): { angvel: number; centreX: number; centreY: number } {
  const pivotVx = (px - grip.pivotX) / dt;
  const pivotVy = (py - grip.pivotY) / dt;
  const dvx = pivotVx - grip.pivotVx;
  const dvy = pivotVy - grip.pivotVy;
  grip.pivotX = px;
  grip.pivotY = py;
  grip.pivotVx = pivotVx;
  grip.pivotVy = pivotVy;

  // From the pivot to the centre: the held point turned with the Ball, reversed.
  let cos = Math.cos(ball.angle);
  let sin = Math.sin(ball.angle);
  const rx = -(grip.localX * cos - grip.localY * sin);
  const ry = -(grip.localX * sin + grip.localY * cos);
  const inertia = 0.5 * ball.radius * ball.radius + rx * rx + ry * ry;
  const angvel = inertia > 0 ? ball.angvel - (rx * dvy - ry * dvx) / inertia : ball.angvel;

  const angle = ball.angle + angvel * dt;
  cos = Math.cos(angle);
  sin = Math.sin(angle);
  return {
    angvel,
    centreX: px - (grip.localX * cos - grip.localY * sin),
    centreY: py - (grip.localX * sin + grip.localY * cos),
  };
}
