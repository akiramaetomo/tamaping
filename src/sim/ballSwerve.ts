// `Swerve`: a spinning Ball curves while it flies, to the side it spins
// toward (seen from above, clockwise curves right), like a curling stone or
// a ball in the air (the Magnus effect). Spec: `Proposed Spinning the Ball
// and Swerve (2026-11-29)`; technique: `docs/tech/spin-and-curve-in-2d.md`.
//
// The force is the simplified Magnus force F = k (omega x V). It is always at
// right angles to the velocity, so it changes only the direction. It is
// applied as an exact turn of the velocity by `rate * omega * dt`
// (`rate` = k / m), which never adds speed, unlike adding the force as an
// impulse each step. The turn rate does not depend on speed or Weight.

// `Strength` 50: the turn rate per unit of spin (1/s per rad/s, i.e. a pure
// number). 0.15 is the example value of the user's study.
export const SWERVE_RATE = 0.15;

// `Strength` 0 to 100 gives a rate of SWERVE_RATE / 4 to SWERVE_RATE * 4,
// doubling every 25 steps.
export function swerveRateFromStrength(strength: number) {
  return SWERVE_RATE * 2 ** ((strength - 50) / 25);
}

// The velocity after one step of `Swerve`. Positive `angvel` is clockwise on
// the y-down screen, and a positive angle turns the velocity clockwise, so a
// clockwise Ball curves right.
export function swerveVelocity(
  velocity: { x: number; y: number },
  angvel: number,
  rate: number,
  dt: number,
): { x: number; y: number } {
  const turn = rate * angvel * dt;
  if (turn === 0) {
    return { x: velocity.x, y: velocity.y };
  }
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  return {
    x: velocity.x * cos - velocity.y * sin,
    y: velocity.x * sin + velocity.y * cos,
  };
}
