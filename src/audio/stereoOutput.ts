// Stereo impact sound (spec `Proposed Stereo Impact Sound`): each impact is
// placed left or right by where it happened across the table. Only the
// left-right placement changes; pitch, length, loudness and which impacts are
// chosen stay as in mono.

export type AudioOutput = 'mono' | 'stereo';

export const AUDIO_OUTPUTS: readonly AudioOutput[] = ['mono', 'stereo'];
// Stereo since the user's hands-on check (2026-11-28); a stored choice wins.
export const DEFAULT_AUDIO_OUTPUT: AudioOutput = 'stereo';

// Share of a hard left or right that a wall hit gets. Below 1 so a wall hit is
// clearly on one side but still faintly in the other ear.
export const STEREO_WIDTH = 0.8;

const AUDIO_OUTPUT_STORAGE_KEY = 'dotping.audioOutput.v1';

// The value given to a `StereoPannerNode` for an impact at `impactPan`
// (-1 left wall .. 1 right wall).
export function voicePan(impactPan: number) {
  const pan = Number.isFinite(impactPan) ? Math.max(-1, Math.min(impactPan, 1)) : 0;
  return pan * STEREO_WIDTH;
}

// What a `StereoPannerNode` does to a mono voice (Web Audio's equal-power
// rule): the share of the voice on each speaker. Mono output plays the voice
// at full level on both.
export function speakerGains(output: AudioOutput, pan: number) {
  if (output === 'mono') {
    return { left: 1, right: 1 };
  }
  const angle = ((voicePan(pan) + 1) / 2) * (Math.PI / 2);
  return { left: Math.cos(angle), right: Math.sin(angle) };
}

export function normalizeAudioOutput(value: unknown): AudioOutput {
  return value === 'stereo' || value === 'mono' ? value : DEFAULT_AUDIO_OUTPUT;
}

// A listening preference of this device, like its volume: kept apart from
// presets and the working state, so every preset sounds the same way here.
export function loadAudioOutput(): AudioOutput {
  try {
    return normalizeAudioOutput(window.localStorage.getItem(AUDIO_OUTPUT_STORAGE_KEY));
  } catch {
    return DEFAULT_AUDIO_OUTPUT;
  }
}

export function saveAudioOutput(output: AudioOutput) {
  try {
    window.localStorage.setItem(AUDIO_OUTPUT_STORAGE_KEY, output);
  } catch {
    // The choice still applies for this session.
  }
}
