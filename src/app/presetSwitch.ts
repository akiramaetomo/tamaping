// What a preset switch does to the scene. Pure and DOM-free. Spec:
// `Proposed: a preset switch starts the work from its initial state`.
//
// `fresh`: the scene is built anew, as `Reset` does, then the preset's start
// is applied; nothing of the previous work (spin, turned angles, a held
// finger) carries over. `keep`: the behaviour before 2026-12-07, kept for a
// side-by-side check: only the start is applied to the scene as it is.
// `Restart` and a `Start` change are light in both: they replay the start
// inside the same work.

export type PresetSwitch = 'fresh' | 'keep';

// `?presetswitch=keep` keeps the old behaviour.
export function presetSwitchFromParams(params: URLSearchParams): PresetSwitch {
  return params.get('presetswitch')?.trim().toLowerCase() === 'keep' ? 'keep' : 'fresh';
}

// Whether a preset switch builds the scene anew. Perf bench presets keep
// their own plain fresh build (`resetScene`), so they are not rebuilt twice.
export function presetSwitchRebuilds(mode: PresetSwitch, bench: boolean): boolean {
  return mode === 'fresh' && !bench;
}

// The overlay's line, only while the old behaviour is used.
export function presetSwitchDebugLines(mode: PresetSwitch): string[] {
  return mode === 'keep' ? ['preset_switch=keep'] : [];
}
