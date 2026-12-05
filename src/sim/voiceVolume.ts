// `Volume` of each voice (Audio card, the last row of the `Ball`,
// `Particle` and `Spin` tabs; spec `Proposed: a Volume for each voice`): a
// gain on that voice alone. Its slider moves in whole decibels, from -20 dB
// to +12 dB, with `Off` (silent) at the left end; 0 dB is the loudness the
// voice had before the control. Presets store the gain factor
// (`10^(dB / 20)`, 1 = 0 dB, 0 = `Off`).

export const VOLUME_DB_RANGE = [-20, 12] as const;
// Slider step 0 is `Off`; step 1 is -20 dB, the last step +12 dB.
export const VOLUME_SLIDER_MAX = VOLUME_DB_RANGE[1] - VOLUME_DB_RANGE[0] + 1;

export function volumeFromDb(db: number): number {
  return 10 ** (db / 20);
}

// The whole decibels of a gain factor, inside the range; null for `Off`.
export function volumeDb(volume: number): number | null {
  if (!(volume > 0) || !Number.isFinite(volume)) {
    return null;
  }
  const db = Math.round(20 * Math.log10(volume));
  return Math.min(Math.max(db, VOLUME_DB_RANGE[0]), VOLUME_DB_RANGE[1]);
}

// A stored gain factor put on the slider's grid (whole decibels or `Off`).
export function normalizeVolume(volume: number): number {
  const db = volumeDb(volume);
  return db === null ? 0 : volumeFromDb(db);
}

export function volumeFromSlider(step: number): number {
  const s = Math.round(Math.min(Math.max(step, 0), VOLUME_SLIDER_MAX));
  return s === 0 ? 0 : volumeFromDb(VOLUME_DB_RANGE[0] + s - 1);
}

export function sliderFromVolume(volume: number): number {
  const db = volumeDb(volume);
  return db === null ? 0 : db - VOLUME_DB_RANGE[0] + 1;
}

// `0 dB`, `+6 dB`, `-12 dB`, `Off`.
export function formatVolume(volume: number): string {
  const db = volumeDb(volume);
  if (db === null) {
    return 'Off';
  }
  return `${db > 0 ? '+' : ''}${db} dB`;
}
