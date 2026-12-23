// How large the Ball's koi picture is painted (spec `Proposed: Koi for the
// Ball's Fish`, rule 4). Pure, no DOM, so it can be tested alone.

// Texels per radius of the koi form's picture at scale 1 (512 texels wide).
export const BALL_KOI_BASE_TEXELS = 50;
// The largest picture: 2048 texels wide, about 200 per radius.
const MAX_SCALE = 4;
// Scales are rounded up to this step, so a small change of size does not
// paint again.
const SCALE_STEP = 0.25;

// The picture's scale for a Ball of `radius` (CSS px) at `pixelScale`
// screen pixels per CSS px: one texel per screen pixel, from scale 1 (the
// dots' picture) up to the cap.
export function ballKoiScale(radius: number, pixelScale: number) {
  const wanted = (radius * pixelScale) / BALL_KOI_BASE_TEXELS;
  return Math.min(Math.max(Math.ceil(wanted / SCALE_STEP) * SCALE_STEP, 1), MAX_SCALE);
}
