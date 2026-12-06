// The simulation's fixed step: every physics step advances the world by this
// much time. It lives in `sim` because it belongs to the simulation; the
// frame clock (`app/stepClock.ts`), the renderer (the spin blur's shutter)
// and `Spin Lab` read it from here.
export const FIXED_STEP_SECONDS = 1 / 60;
