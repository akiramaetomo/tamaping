import {
  FACTORY_PRESETS,
  presetSnapshotsEqual,
  presetTuningEqual,
  type PresetSettings,
  type UserPreset,
} from '../sim/presets';
import { DEFAULT_PRESET_START, type PresetStart } from '../sim/presetStart';
import { BENCH_DESIGN_VIEWPORT, benchPresetForValue } from '../sim/benchPresets';
import { DEFAULT_DESIGN_VIEWPORT, type Viewport } from '../sim/viewScale';
import { effectivePresetMessageText } from './messageFormation';

// Resolves a preset select value (`custom`, `factory:<id>`, `user:<index>` or
// the perf-only `bench:<id>`) against the preset lists. No DOM access.

type UserPresetSlots = ReadonlyArray<UserPreset | null>;

export type PresetEditOutcome = 'applied' | 'modified' | 'custom';

function factoryPresetFor(value: string) {
  if (!value.startsWith('factory:')) {
    return undefined;
  }
  const id = value.slice('factory:'.length);
  return FACTORY_PRESETS.find((preset) => preset.id === id);
}

function userPresetFor(value: string, userPresets: UserPresetSlots) {
  if (!value.startsWith('user:')) {
    return undefined;
  }
  const index = Number(value.slice('user:'.length));
  return userPresets[index] ?? undefined;
}

// Formation label for the name formation and Save/Export; `null` for Custom.
export function presetFormationLabel(value: string, userPresets: UserPresetSlots) {
  const bench = benchPresetForValue(value);
  if (bench) {
    return effectivePresetMessageText(bench.name, null);
  }
  if (!value.startsWith('factory:') && !value.startsWith('user:')) {
    return null;
  }
  const preset = factoryPresetFor(value) ?? userPresetFor(value, userPresets);
  return effectivePresetMessageText(preset?.name, preset?.formationLabel);
}

export function presetMessageText(value: string, userPresets: UserPresetSlots) {
  return presetFormationLabel(value, userPresets) ?? 'Custom';
}

export function presetExportName(value: string, userPresets: UserPresetSlots) {
  const preset = factoryPresetFor(value) ?? userPresetFor(value, userPresets) ?? benchPresetForValue(value);
  return preset?.name ?? 'Current';
}

// `dotping-user-presets` becomes `dotping-user-presets-2026-11-05.json`, in the
// viewer's local date.
export function presetExportFilename(base: string, date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${base}-${date.getFullYear()}-${month}-${day}.json`;
}

export function presetSettingsForValue(
  value: string,
  userPresets: UserPresetSlots,
): PresetSettings | null {
  const preset = factoryPresetFor(value) ?? userPresetFor(value, userPresets) ?? benchPresetForValue(value);
  return preset?.settings ?? null;
}

// Presets without a record use the default screen; bench presets pin their own
// so every device runs the same world.
export function designViewportForPresetValue(
  value: string,
  userPresets: UserPresetSlots,
): Viewport {
  if (benchPresetForValue(value)) {
    return BENCH_DESIGN_VIEWPORT;
  }
  const preset = factoryPresetFor(value) ?? userPresetFor(value, userPresets);
  return preset?.designViewport ?? DEFAULT_DESIGN_VIEWPORT;
}

// The start a preset shows at its first moment. Bench presets and presets
// without a stored start use the default; `null` when no preset matches.
export function presetStartForValue(
  value: string,
  userPresets: UserPresetSlots,
): PresetStart | null {
  const preset = factoryPresetFor(value) ?? userPresetFor(value, userPresets) ?? benchPresetForValue(value);
  if (!preset) {
    return null;
  }
  return { ...('start' in preset && preset.start ? preset.start : DEFAULT_PRESET_START) };
}

// Compared field by field, so two presets built in a different key order are
// still equal (structure audit F2). Missing and empty My Panel rows differ:
// missing shows the browser's own My Panel.
export function presetSettingsEqual(a: PresetSettings, b: PresetSettings) {
  return presetTuningEqual(a, b)
    && (a.pinnedGroup ?? null) === (b.pinnedGroup ?? null)
    && Boolean(a.snapPinned) === Boolean(b.snapPinned)
    && listsEqual(a.myPanelItems, b.myPanelItems, (x, y) => x === y)
    && listsEqual(a.snapshots, b.snapshots, (x, y) => (x === null && y === null) || presetSnapshotsEqual(x, y));
}

function listsEqual<T>(a: readonly T[] | undefined, b: readonly T[] | undefined, same: (x: T, y: T) => boolean) {
  if (a === undefined || b === undefined) {
    return a === b;
  }
  return a.length === b.length && a.every((item, index) => same(item, b[index]));
}

// What the preset selection shows after a setting or pin change: back to the
// applied preset, a modified preset, or Custom when nothing was applied.
export function presetEditOutcome(
  current: PresetSettings,
  snapshot: PresetSettings | null,
  activeValue: string,
): PresetEditOutcome {
  if (snapshot && presetSettingsEqual(current, snapshot)) {
    return 'applied';
  }
  if (snapshot && activeValue !== 'custom') {
    return 'modified';
  }
  return 'custom';
}
