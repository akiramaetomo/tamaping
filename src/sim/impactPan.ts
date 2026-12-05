// Where an impact happened across the table, for stereo sound (spec
// `Proposed Stereo Impact Sound`): -1 at the left wall, 0 in the middle, 1 at
// the right wall. Height on the table does not matter. How far this is turned
// into left / right is the audio's choice (`STEREO_WIDTH`).
export function impactPan(x: number, width: number) {
  if (!(width > 0) || !Number.isFinite(x)) {
    return 0;
  }
  const pan = (x / width) * 2 - 1;
  return pan < -1 ? -1 : pan > 1 ? 1 : pan;
}
