import {
  DEFAULT_SETTINGS,
  type AudioSpinSound,
  type AudioWaveform,
  BALL_SKIN_CHOICES,
  FISH_SKINS,
  CRAWLER_BUILDS,
  CRAWLER_PATTERNS,
  CRAWLER_SKINS,
  CRAWL_SWAYS,
  CRAWL_WANDERS,
  CRAWLER_WAVES,
  DOT_RESISTANCES,
  PARTICLE_SHAPES,
  PARTICLE_SKIN_CHOICES,
  PARTICLE_SKIN_COLORS,
  BALL_SHAPES,
  FX_RANGES,
  SETTING_RANGES,
  type BallPalette,
  type DotpingSettings,
  type ParticlePalette,
  SHAPE_TURNS,
  type ShapeTurn,
} from './settings';
import { ballKoiCoat, koiCoats, storedKoi } from './koi';
import { FACTORY_PRESET_DEFINITION_DATA } from './factoryPresetData';
import { factoryPresetGenreLabel } from './factoryPresetGenres';
import { STARTER_USER_PRESET_DATA } from './starterPresetData';
import type { PresetDataEntry } from './presetData';
import {
  DEFAULT_PRESET_START,
  normalizePresetStart,
  type PresetStart,
} from './presetStart';
import { normalizeDesignViewport, type Viewport } from './viewScale';
import { normalizeVolume } from './voiceVolume';

export const USER_PRESET_COUNT = 60;
export const PRESET_EXPORT_SCHEMA_VERSION = 17;
export const PRESET_NAME_MAX_LENGTH = 40;
export const AUTOSAVE_WORKING_PRESET_NAME = 'Autosave working';
export const PRESET_MY_PANEL_MAX_ITEMS = 10;
// My Panel snapshot slots per preset. Spec: `Proposed My Panel Snapshots`.
export const PRESET_SNAPSHOT_COUNT = 4;

// v2 holds 60 slots. v1 is the 30-slot key of 0.2.7 and earlier: it is read
// once to fill v2 and never written again, so an old tab left open after an
// update cannot cut the list, and v1 stays as a copy from before the update.
export const USER_PRESET_STORAGE_KEY = 'dotping.userPresets.v2';
export const LEGACY_USER_PRESET_STORAGE_KEY = 'dotping.userPresets.v1';
// Set once the starter presets were offered to this browser, whether they went
// in or not, so they never come back after the player deletes them.
export const STARTER_PRESETS_FLAG_KEY = 'dotping.starterPresets.v1';
const EXPORT_KIND = 'dotping-presets';
const BALL_PALETTES: readonly BallPalette[] = [
  'black',
  'blue',
  'green',
  'yellow',
  'red',
  'pink',
  'orange',
  'white',
];
const PARTICLE_PALETTES: readonly ParticlePalette[] = [
  'blue',
  'green',
  'yellow',
  'red',
  'pink',
  'orange',
  'white',
  'pastel',
  'colorful',
];
const AUDIO_WAVEFORMS: readonly AudioWaveform[] = ['sine', 'triangle', 'sawtooth', 'square'];
const AUDIO_SPIN_SOUNDS: readonly AudioSpinSound[] = ['off', 'hum', 'whirr', 'whistle', 'custom'];
const PINNED_GROUPS = ['my', 'mode', 'ball', 'spin', 'particles', 'interaction', 'audio'] as const;

export type PresetPinnedGroup = (typeof PINNED_GROUPS)[number] | null;

// Every setting a preset stores, in the order presets write them. The
// preset type, `presetFromSettings` and the Modified comparison come from
// this list; `normalizePresetSettings` still needs a rule per key (the type
// makes a missing rule a compile error). Engine choices and URL switches
// (`overlapEngine`, `rayDrawing` and so on) are left out on purpose.
export const PRESET_TUNING_KEYS = [
  'collisionMode',
  'particlePalette',
  'dotCombiMode',
  'gravityMode',
  'gravityStrength',
  'gravityCore',
  'gravityCoreRadius',
  'gravityReaction',
  'tiltMode',
  'tiltStrength',
  'tiltDeadZone',
  'particleCount',
  'particleRadius',
  'particleSizeSpread',
  'particleMass',
  'particleLeaderVisible',
  'particleRimWidth',
  'particleBrightnessResponse',
  'particleGlowMode',
  'particleGlowVividness',
  'contactRestitution',
  'particleFriction',
  'particleLinearDamping',
  'particleSpinDamping',
  'controlBallPalette',
  'controlBallRimEnabled',
  'controlBallMode',
  'controlBallRadius',
  'controlBallMass',
  'controlBallFriction',
  'controlBallLinearDamping',
  'ballWeave',
  'ballWeaveAgility',
  'ballWeaveSight',
  'ballWeaveWalls',
  'ballSpinDamping',
  'ballSpinByHand',
  'ballSpinMotor',
  'ballSpinDrive',
  'ballSpinTorque',
  'ballSwerve',
  'ballSwerveStrength',
  'wallRestitution',
  'wallFriction',
  'audioBallWaveform',
  'audioBallFrequencyHz',
  'audioBallFrequencySpread',
  'audioBallAttackMs',
  'audioBallReleaseMs',
  'audioParticleWaveform',
  'audioParticleFrequencyHz',
  'audioParticleFrequencySpread',
  'audioParticleAttackMs',
  'audioParticleReleaseMs',
  'audioSpinSound',
  'audioSpinMarks',
  'audioSpinWave1',
  'audioSpinWave2',
  'audioSpinRatio',
  'audioSpinMix',
  'audioSpinRetrigger',
  'audioSpinPegs',
  'audioSpinAttackMs',
  'audioSpinReleaseMs',
  'audioBallVolume',
  'audioParticleVolume',
  'audioSpinVolume',
  'particleShape',
  'particleCrawlerBuild',
  'particleCrawlerSkin',
  'particleCrawlerPattern',
  'particleCrawlerSquirm',
  'particleCrawlerWave',
  'particleCrawl',
  'particleCrawlWander',
  'particleCrawlTurns',
  'particleCrawlSway',
  'particleCrawlPulse',
  'particleResistance',
  'particleShapeTurn',
  'particleTurnTime',
  'particleKeel',
  'particleWeave',
  'particleWeaveTurn',
  'particleWeaveSight',
  'particleShapeCurve',
  'particleShapeOpacity',
  'particleFxRays',
  'particleFxRaysTurn',
  'particleFxRaysCurve',
  'particleFxTrail',
  'particleFxTrailOpacity',
  'particleFxTrailLength',
  'particleFxAfterglow',
  'particleFxAfterglowStrength',
  'particleFxAfterglowLength',
  'particleSkin',
  'particleSkinColor',
  'particleSkinGloss',
  'particleSkinGlass',
  'particleFishSkin',
  'particleKoi',
  'ballFishSkin',
  'ballKoi',
  'ballSkin',
  'ballSkinColor',
  'ballSkinGloss',
  'ballShape',
  'ballCrawlerBuild',
  'ballCrawlerSkin',
  'ballCrawlerPattern',
  'ballCrawlerSquirm',
  'ballCrawlerWave',
  'ballShapeTurn',
  'ballShapeCurve',
  'ballShapeOpacity',
  'ballFxRays',
  'ballFxRaysTurn',
  'ballFxRaysCurve',
  'ballFxTrail',
  'ballFxTrailOpacity',
  'ballFxTrailLength',
  'ballFxAfterglow',
  'ballFxAfterglowStrength',
  'ballFxAfterglowLength',
] as const satisfies readonly (keyof DotpingSettings)[];

type PresetTuningSettings = Pick<DotpingSettings, (typeof PRESET_TUNING_KEYS)[number]>;

type LegacySharedAudioPresetSettings = {
  audioFrequencyHz?: unknown;
  audioFrequencySpread?: unknown;
  audioDurationMs?: unknown;
  // Before 2026-12-11: each voice's `Sound Len.` (now `Release`).
  audioBallDurationMs?: unknown;
  audioParticleDurationMs?: unknown;
  // Before schema 17: `Spin grip` on or off (now `ballSpinByHand`).
  ballSpinGrip?: unknown;
  // Only on the unmerged `feat/spin-input` (2026-12-03): the way the fingers
  // spun the Ball (`off`, `pivot`, `spinFlick`, `twist`).
  ballSpinInput?: unknown;
};

// The values one My Panel snapshot slot holds: everything a preset stores
// except its pin, its My Panel rows and its snapshots.
export type PresetSnapshot = PresetTuningSettings;
export type PresetSnapshotSlots = Array<PresetSnapshot | null>;

export type PresetSettings = PresetTuningSettings & {
  pinnedGroup?: PresetPinnedGroup;
  // The preset's own My Panel rows, in order. Missing means the preset has no
  // rows and shows the browser's own My Panel; empty means an empty panel.
  myPanelItems?: string[];
  // Snap panel slots, always `PRESET_SNAPSHOT_COUNT` long. Missing means
  // every slot is empty.
  snapshots?: PresetSnapshotSlots;
  // The Snap panel's own pin, apart from `pinnedGroup`. Missing means unpinned.
  snapPinned?: boolean;
};

export type FactoryPreset = {
  id: string;
  name: string;
  // The drop-down group (`factoryPresetGenres.ts`); not stored in files.
  genre: string;
  formationLabel?: string;
  // Screen the preset was tuned on, as for user presets. Missing means the
  // default phone design screen.
  designViewport?: Viewport;
  // What the preset shows at its first moment.
  start: PresetStart;
  settings: PresetSettings;
};

export type UserPreset = {
  name: string;
  formationLabel?: string;
  // Screen the preset was tuned on (world size at save). Missing means the
  // default phone design screen. Not part of the Modified comparison.
  designViewport?: Viewport;
  // Start state. Missing means the default start. Not part of the Modified
  // comparison either: it is metadata, like `formationLabel`.
  start?: PresetStart;
  settings: PresetSettings;
};

export type PresetExportFile = {
  kind: typeof EXPORT_KIND;
  schemaVersion: typeof PRESET_EXPORT_SCHEMA_VERSION;
  exportedAt: string;
  source: 'current' | 'user-presets' | 'autosave';
  presets: UserPreset[];
  // Autosave only: the tuning in progress when the file was written.
  working?: UserPreset;
};

const DEFAULT_PRESET = presetFromSettings(DEFAULT_SETTINGS);

// Factory entries are written in the user preset shape (see `PresetDataEntry`)
// and used as written. The number in the name follows the list order.
function factoryPreset(entry: PresetDataEntry, index: number): FactoryPreset {
  const formationLabel = sanitizeFormationLabel(entry.formationLabel);
  const design = normalizeDesignViewport(entry.designViewport);
  return {
    id: `factory-${index + 1}`,
    name: `${index + 1}. ${entry.name}`,
    genre: factoryPresetGenreLabel(entry.name),
    ...(formationLabel ? { formationLabel } : {}),
    ...(design ? { designViewport: design } : {}),
    start: entry.start ? normalizePresetStart(entry.start) : { ...DEFAULT_PRESET_START },
    settings: {
      ...DEFAULT_PRESET,
      ...normalizePresetSettings(entry.settings),
    },
  };
}

export const FACTORY_PRESETS: readonly FactoryPreset[] = FACTORY_PRESET_DEFINITION_DATA.map(factoryPreset);
export const FACTORY_PRESET_COUNT = FACTORY_PRESETS.length;

// The starter set that fills an empty user preset area once per browser.
export const STARTER_USER_PRESETS: readonly UserPreset[] = STARTER_USER_PRESET_DATA
  .map((entry, index) => normalizeUserPreset(entry, index))
  .filter((preset): preset is UserPreset => Boolean(preset));

export function presetFromSettings(
  settings: DotpingSettings,
  pinnedGroup: PresetPinnedGroup = null,
  myPanelItems?: readonly string[],
  snapshots?: readonly (PresetSnapshot | null)[],
  snapPinned = false,
): PresetSettings {
  const slots = snapshotSlotsField(snapshots);
  return {
    pinnedGroup,
    ...(myPanelItems ? { myPanelItems: [...myPanelItems] } : {}),
    ...(slots ? { snapshots: slots } : {}),
    ...(snapPinned ? { snapPinned: true } : {}),
    ...presetTuningFromSettings(settings),
  };
}

// The stored values of `settings`, in `PRESET_TUNING_KEYS` order.
export function presetTuningFromSettings(settings: DotpingSettings): PresetTuningSettings {
  const tuning: Partial<Record<keyof DotpingSettings, unknown>> = {};
  for (const key of PRESET_TUNING_KEYS) {
    tuning[key] = settings[key];
  }
  return tuning as PresetTuningSettings;
}

// One snapshot of the current values, in the fixed key order of
// `presetFromSettings`.
export function presetSnapshotFromSettings(settings: DotpingSettings): PresetSnapshot {
  const { pinnedGroup: _pinnedGroup, snapPinned: _snapPinned, ...snapshot } = presetFromSettings(settings);
  return snapshot;
}

export function emptySnapshotSlots(): PresetSnapshotSlots {
  return Array.from({ length: PRESET_SNAPSHOT_COUNT }, () => null);
}

// Key by key, so the order an object was built in does not matter.
export function presetTuningEqual(a: PresetTuningSettings, b: PresetTuningSettings) {
  return PRESET_TUNING_KEYS.every((key) => a[key] === b[key]);
}

export function presetSnapshotsEqual(a: PresetSnapshot | null, b: PresetSnapshot | null) {
  return a !== null && b !== null && presetTuningEqual(a, b);
}

// The slot list a preset stores: a fixed length, each slot rebuilt in the
// canonical key order. A list with no filled slot is not stored at all, so a
// preset without snapshots and one with only empty slots compare equal.
function snapshotSlotsField(
  snapshots: readonly (PresetSnapshot | null)[] | undefined,
): PresetSnapshotSlots | null {
  if (!snapshots) {
    return null;
  }
  const slots = emptySnapshotSlots().map((_, index) => {
    const snapshot = snapshots[index];
    return snapshot ? presetSnapshotFromSettings({ ...DEFAULT_SETTINGS, ...snapshot }) : null;
  });
  return slots.some(Boolean) ? slots : null;
}

export type PresetStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function loadUserPresets(storage: PresetStorage | null = browserStorage()): Array<UserPreset | null> {
  const empty = emptyUserPresetSlots();
  const raw = readStorage(storage, USER_PRESET_STORAGE_KEY);
  const migrating = raw === null;
  const source = migrating ? readStorage(storage, LEGACY_USER_PRESET_STORAGE_KEY) : raw;
  if (!source) {
    return offerStarterPresets(empty, storage);
  }

  let presets = empty;
  try {
    const parsed = JSON.parse(source);
    if (Array.isArray(parsed)) {
      presets = empty.map((_, index) => normalizeUserPreset(parsed[index], index));
    }
  } catch {
    // Unreadable data is left in storage untouched, and no starters go in.
    return empty;
  }

  if (migrating) {
    writeUserPresetStorage(presets, storage);
  }
  return offerStarterPresets(presets, storage);
}

// The starter presets go in once per browser, and only into an area with no
// saved preset. A browser that already holds presets is marked as offered too,
// so deleting them all later does not bring the starters in.
function offerStarterPresets(
  presets: Array<UserPreset | null>,
  storage: PresetStorage | null,
): Array<UserPreset | null> {
  if (readStorage(storage, STARTER_PRESETS_FLAG_KEY) !== null) {
    return presets;
  }
  try {
    storage?.setItem(STARTER_PRESETS_FLAG_KEY, '1');
  } catch {
    // Without storage the starters show for this session only.
  }
  if (presets.some(Boolean)) {
    return presets;
  }
  const next = copyUserPresetSlots(STARTER_USER_PRESETS.map((preset) => ({
    ...preset,
    settings: { ...preset.settings },
  })));
  writeUserPresetStorage(next, storage);
  return next;
}

export function saveUserPreset(
  presets: Array<UserPreset | null>,
  index: number,
  name: string,
  settings: PresetSettings,
  formationLabel?: string | null,
  designViewport?: Viewport | null,
  start?: PresetStart | null,
) {
  const next = copyUserPresetSlots(presets);
  const label = sanitizeFormationLabel(formationLabel);
  const design = normalizeDesignViewport(designViewport);
  next[index] = {
    name: sanitizePresetName(name, index),
    ...(label ? { formationLabel: label } : {}),
    ...(design ? { designViewport: design } : {}),
    ...startField(start),
    settings: normalizePresetSettings(settings),
  };
  writeUserPresetStorage(next);
  return next;
}

export function deleteUserPreset(
  presets: Array<UserPreset | null>,
  index: number,
) {
  const next = copyUserPresetSlots(presets);
  next[index] = null;
  writeUserPresetStorage(next);
  return next;
}

export function parsePresetExport(jsonText: string): UserPreset[] {
  const parsed = JSON.parse(jsonText);
  const sourcePresets = Array.isArray(parsed)
    ? parsed
    : isPresetExportLike(parsed)
      ? [...parsed.presets, ...(parsed.working ? [parsed.working] : [])]
      : [];

  return sourcePresets
    .map((preset, index) => normalizeUserPreset(preset, index))
    .filter((preset): preset is UserPreset => Boolean(preset));
}

// Import keeps the work in progress of an `Auto Backup` file apart, so it can
// be offered separately instead of being added like a saved preset.
export function parsePresetImportFile(jsonText: string): {
  presets: UserPreset[];
  working: UserPreset | null;
} {
  const parsed = JSON.parse(jsonText);
  const sourcePresets = Array.isArray(parsed)
    ? parsed
    : isPresetExportLike(parsed)
      ? parsed.presets
      : [];
  const working = !Array.isArray(parsed) && isPresetExportLike(parsed) && parsed.working
    ? normalizeUserPreset(parsed.working, sourcePresets.length)
    : null;

  return {
    presets: sourcePresets
      .map((preset, index) => normalizeUserPreset(preset, index))
      .filter((preset): preset is UserPreset => Boolean(preset)),
    working,
  };
}

export function createCurrentPresetExport(
  name: string,
  settings: DotpingSettings,
  pinnedGroup: PresetPinnedGroup = null,
  formationLabel?: string | null,
  designViewport?: Viewport | null,
  myPanelItems?: readonly string[],
  start?: PresetStart | null,
  snapshots?: readonly (PresetSnapshot | null)[],
  snapPinned = false,
): PresetExportFile {
  const label = sanitizeFormationLabel(formationLabel);
  const design = normalizeDesignViewport(designViewport);
  return createPresetExport('current', [
    {
      name: name.trim() || 'Current',
      ...(label ? { formationLabel: label } : {}),
      ...(design ? { designViewport: design } : {}),
      ...startField(start),
      settings: presetFromSettings(settings, pinnedGroup, myPanelItems, snapshots, snapPinned),
    },
  ]);
}

export function createUserPresetExport(
  presets: Array<UserPreset | null>,
): PresetExportFile {
  return createPresetExport(
    'user-presets',
    presets.filter((preset): preset is UserPreset => Boolean(preset)),
  );
}

export function createAutosaveExport(
  presets: Array<UserPreset | null>,
  settings: PresetSettings,
  formationLabel?: string | null,
  designViewport?: Viewport | null,
  start?: PresetStart | null,
): PresetExportFile {
  const label = sanitizeFormationLabel(formationLabel);
  const design = normalizeDesignViewport(designViewport);
  return {
    ...createPresetExport(
      'autosave',
      presets.filter((preset): preset is UserPreset => Boolean(preset)),
    ),
    working: {
      name: AUTOSAVE_WORKING_PRESET_NAME,
      ...(label ? { formationLabel: label } : {}),
      ...(design ? { designViewport: design } : {}),
      ...startField(start),
      settings: normalizePresetSettings(settings),
    },
  };
}

function createPresetExport(
  source: PresetExportFile['source'],
  presets: UserPreset[],
): PresetExportFile {
  return {
    kind: EXPORT_KIND,
    schemaVersion: PRESET_EXPORT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    source,
    presets: presets.map((preset, index) => {
      const formationLabel = sanitizeFormationLabel(preset.formationLabel);
      const design = normalizeDesignViewport(preset.designViewport);
      return {
        name: sanitizePresetName(preset.name, index),
        ...(formationLabel ? { formationLabel } : {}),
        ...(design ? { designViewport: design } : {}),
        ...startField(preset.start),
        settings: normalizePresetSettings(preset.settings),
      };
    }),
  };
}

function browserStorage(): PresetStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readStorage(storage: PresetStorage | null, key: string) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeUserPresetStorage(
  presets: Array<UserPreset | null>,
  storage: PresetStorage | null = browserStorage(),
) {
  try {
    storage?.setItem(USER_PRESET_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Keep in-memory presets for the current session even if storage fails.
  }
}

// Writes a whole slot list, as an import does after its review.
export function storeUserPresets(presets: Array<UserPreset | null>) {
  const next = copyUserPresetSlots(presets);
  writeUserPresetStorage(next);
  return next;
}

function emptyUserPresetSlots(): Array<UserPreset | null> {
  return Array.from({ length: USER_PRESET_COUNT }, () => null);
}

function copyUserPresetSlots(presets: Array<UserPreset | null>) {
  const next = emptyUserPresetSlots();
  for (let i = 0; i < next.length; i += 1) {
    next[i] = presets[i] ?? null;
  }
  return next;
}

export function normalizeUserPreset(value: unknown, index = 0): UserPreset | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as Partial<UserPreset>;
  if (!candidate.settings || typeof candidate.settings !== 'object') {
    return null;
  }

  const settings = normalizePresetSettings(candidate.settings);
  const formationLabel = sanitizeFormationLabel(candidate.formationLabel);
  const design = normalizeDesignViewport(candidate.designViewport);
  return {
    name: sanitizePresetName(candidate.name, index),
    ...(formationLabel ? { formationLabel } : {}),
    ...(design ? { designViewport: design } : {}),
    ...startField(candidate.start),
    settings,
  };
}

// A start is stored only when present, so older presets keep reading as the
// default start.
function startField(start: unknown): { start?: PresetStart } {
  return start && typeof start === 'object' ? { start: normalizePresetStart(start) } : {};
}

export function normalizePresetSettings(value: unknown): PresetSettings {
  const source = value && typeof value === 'object'
    ? (value as Partial<PresetSettings> & LegacySharedAudioPresetSettings)
    : {};
  const base = DEFAULT_PRESET;
  const legacyFrequencyHz = rangeValue(source.audioFrequencyHz, base.audioBallFrequencyHz, SETTING_RANGES.audioFrequencyHz);
  const legacyFrequencySpread = rangeValue(
    source.audioFrequencySpread,
    base.audioBallFrequencySpread,
    SETTING_RANGES.audioFrequencySpread,
  );
  // `Sound Len.` (start to silence, with a 1 ms attack) became `Release`
  // (peak to silence) on 2026-12-11: an old length less 1 ms falls the same.
  const legacyReleaseMs = source.audioDurationMs === undefined
    ? base.audioBallReleaseMs
    : releaseFromSoundLength(source.audioDurationMs);

  const normalized: PresetSettings = {
    collisionMode: source.collisionMode === 'independence-overlapping'
      ? 'independence-overlapping'
      : source.collisionMode === 'collision-physical'
        ? 'collision-physical'
        : base.collisionMode,
    particlePalette: oneOf(source.particlePalette, PARTICLE_PALETTES)
      ?? base.particlePalette,
    dotCombiMode: oneOf(source.dotCombiMode, ['off', 'velocity']) ?? base.dotCombiMode,
    gravityMode: oneOf(source.gravityMode, ['none', 'gravity', 'antigravity'])
      ?? base.gravityMode,
    gravityStrength: rangeValue(source.gravityStrength, base.gravityStrength, SETTING_RANGES.gravityStrength),
    gravityCore: booleanValue(source.gravityCore, base.gravityCore),
    gravityCoreRadius: rangeValue(source.gravityCoreRadius, base.gravityCoreRadius, SETTING_RANGES.gravityCoreRadius),
    gravityReaction: booleanValue(source.gravityReaction, base.gravityReaction),
    tiltMode: oneOf(source.tiltMode, ['off', 'fixed', 'device']) ?? base.tiltMode,
    tiltStrength: rangeValue(source.tiltStrength, base.tiltStrength, SETTING_RANGES.tiltStrength),
    tiltDeadZone: rangeValue(source.tiltDeadZone, base.tiltDeadZone, SETTING_RANGES.tiltDeadZone),
    particleCount: rangeValue(source.particleCount, base.particleCount, SETTING_RANGES.particleCount),
    particleRadius: rangeValue(source.particleRadius, base.particleRadius, SETTING_RANGES.particleRadius),
    particleSizeSpread: rangeValue(source.particleSizeSpread, base.particleSizeSpread, SETTING_RANGES.particleSizeSpread),
    particleMass: rangeValue(source.particleMass, base.particleMass, SETTING_RANGES.particleMass),
    particleLeaderVisible: booleanValue(
      source.particleLeaderVisible,
      base.particleLeaderVisible,
    ),
    particleRimWidth: rangeValue(source.particleRimWidth, base.particleRimWidth, SETTING_RANGES.particleRimWidth),
    particleBrightnessResponse: rangeValue(source.particleBrightnessResponse, base.particleBrightnessResponse, SETTING_RANGES.particleBrightnessResponse),
    particleGlowMode: oneOf(source.particleGlowMode, [
      'gold',
      'white',
      'cyan',
      'pink',
      'red',
      'green',
      'rainbow',
    ]) ?? base.particleGlowMode,
    particleGlowVividness: rangeValue(source.particleGlowVividness, base.particleGlowVividness, SETTING_RANGES.particleGlowVividness),
    contactRestitution: finiteNumber(source.contactRestitution, base.contactRestitution),
    particleFriction: finiteNumber(source.particleFriction, base.particleFriction),
    particleLinearDamping: rangeValue(source.particleLinearDamping, base.particleLinearDamping, SETTING_RANGES.linearDamping),
    particleSpinDamping: rangeValue(source.particleSpinDamping, base.particleSpinDamping, SETTING_RANGES.linearDamping),
    controlBallPalette: normalizeBallPalette(source.controlBallPalette)
      ?? base.controlBallPalette,
    controlBallRimEnabled: booleanValue(
      source.controlBallRimEnabled,
      base.controlBallRimEnabled,
    ),
    controlBallMode: oneOf(source.controlBallMode, ['persistent', 'touch'])
      ?? base.controlBallMode,
    ballWeave: booleanValue(source.ballWeave, base.ballWeave),
    ballWeaveAgility: rangeValue(source.ballWeaveAgility, base.ballWeaveAgility, SETTING_RANGES.ballWeaveAgility),
    ballWeaveSight: rangeValue(source.ballWeaveSight, base.ballWeaveSight, SETTING_RANGES.ballWeaveSight),
    ballWeaveWalls: booleanValue(source.ballWeaveWalls, base.ballWeaveWalls),
    ballSpinDamping: rangeValue(source.ballSpinDamping, base.ballSpinDamping, SETTING_RANGES.linearDamping),
    ballSpinByHand: ballSpinByHandValue(source) ?? base.ballSpinByHand,
    ballSpinMotor: ballSpinMotorValue(source) ?? base.ballSpinMotor,
    ballSpinDrive: rangeValue(source.ballSpinDrive, base.ballSpinDrive, SETTING_RANGES.ballSpinDrive),
    // `Torque` (2026-12-05): presets from before it load 1x (the motor then).
    ballSpinTorque: rangeValue(source.ballSpinTorque, base.ballSpinTorque, SETTING_RANGES.ballSpinTorque),
    ballSwerve: booleanValue(source.ballSwerve, base.ballSwerve),
    ballSwerveStrength: rangeValue(source.ballSwerveStrength, base.ballSwerveStrength, SETTING_RANGES.ballSwerveStrength),
    controlBallRadius: rangeValue(source.controlBallRadius, base.controlBallRadius, SETTING_RANGES.controlBallRadius),
    controlBallMass: rangeValue(source.controlBallMass, base.controlBallMass, SETTING_RANGES.controlBallMass),
    controlBallFriction: finiteNumber(source.controlBallFriction, base.controlBallFriction),
    controlBallLinearDamping: rangeValue(source.controlBallLinearDamping, base.controlBallLinearDamping, SETTING_RANGES.linearDamping),
    wallRestitution: finiteNumber(source.wallRestitution, base.wallRestitution),
    wallFriction: rangeValue(source.wallFriction, base.wallFriction, SETTING_RANGES.wallFriction),
    audioBallWaveform: oneOf(source.audioBallWaveform, AUDIO_WAVEFORMS)
      ?? base.audioBallWaveform,
    audioBallFrequencyHz: rangeValue(source.audioBallFrequencyHz, legacyFrequencyHz, SETTING_RANGES.audioFrequencyHz),
    audioBallFrequencySpread: rangeValue(source.audioBallFrequencySpread, legacyFrequencySpread, SETTING_RANGES.audioFrequencySpread),
    // `Attack` (2026-12-11): presets from before it load 1 ms, as they sounded.
    audioBallAttackMs: rangeValue(source.audioBallAttackMs, base.audioBallAttackMs, SETTING_RANGES.audioAttackMs),
    audioBallReleaseMs: releaseValue(source.audioBallReleaseMs, source.audioBallDurationMs, legacyReleaseMs),
    audioParticleWaveform: oneOf(source.audioParticleWaveform, AUDIO_WAVEFORMS)
      ?? base.audioParticleWaveform,
    audioParticleFrequencyHz: rangeValue(source.audioParticleFrequencyHz, legacyFrequencyHz, SETTING_RANGES.audioFrequencyHz),
    audioParticleFrequencySpread: rangeValue(source.audioParticleFrequencySpread, legacyFrequencySpread, SETTING_RANGES.audioFrequencySpread),
    audioParticleAttackMs: rangeValue(source.audioParticleAttackMs, base.audioParticleAttackMs, SETTING_RANGES.audioAttackMs),
    audioParticleReleaseMs: releaseValue(source.audioParticleReleaseMs, source.audioParticleDurationMs, legacyReleaseMs),
    // The spin sound (2026-12-05): presets from before it load the default,
    // `Hum` on (Sine + Sine, +6 dB; user: follow the default). `Marks` is a
    // whole number.
    audioSpinSound: oneOf(source.audioSpinSound, AUDIO_SPIN_SOUNDS) ?? base.audioSpinSound,
    audioSpinMarks: Math.round(rangeValue(source.audioSpinMarks, base.audioSpinMarks, SETTING_RANGES.audioSpinMarks)),
    audioSpinWave1: oneOf(source.audioSpinWave1, AUDIO_WAVEFORMS) ?? base.audioSpinWave1,
    audioSpinWave2: oneOf(source.audioSpinWave2, AUDIO_WAVEFORMS) ?? base.audioSpinWave2,
    audioSpinRatio: rangeValue(source.audioSpinRatio, base.audioSpinRatio, SETTING_RANGES.audioSpinRatio),
    audioSpinMix: rangeValue(source.audioSpinMix, base.audioSpinMix, SETTING_RANGES.audioSpinMix),
    // `Retrigger` (2026-12-08): presets from before it load it off, so they
    // sound as before. `Pegs` is a whole number.
    audioSpinRetrigger: booleanValue(source.audioSpinRetrigger, base.audioSpinRetrigger),
    audioSpinPegs: Math.round(rangeValue(source.audioSpinPegs, base.audioSpinPegs, SETTING_RANGES.audioSpinPegs)),
    audioSpinAttackMs: rangeValue(source.audioSpinAttackMs, base.audioSpinAttackMs, SETTING_RANGES.audioSpinAttackMs),
    audioSpinReleaseMs: rangeValue(source.audioSpinReleaseMs, base.audioSpinReleaseMs, SETTING_RANGES.audioSpinReleaseMs),
    // `Volume` per voice (2026-12-05): presets from before it load the
    // defaults (0 dB; the spin sound +6 dB).
    audioBallVolume: volumeValue(source.audioBallVolume, base.audioBallVolume),
    audioParticleVolume: volumeValue(source.audioParticleVolume, base.audioParticleVolume),
    audioSpinVolume: volumeValue(source.audioSpinVolume, base.audioSpinVolume),
    // Shapes and effects (round 10). Missing keys take the defaults, so a
    // preset saved before them always looks the same.
    particleShape: oneOf(source.particleShape, PARTICLE_SHAPES) ?? base.particleShape,
    // `Crawler`, `Crawl` and `Resistance` (2026-12-20): presets from before
    // them load the defaults, which change nothing.
    particleCrawlerBuild: oneOf(source.particleCrawlerBuild, CRAWLER_BUILDS) ?? base.particleCrawlerBuild,
    particleCrawlerSkin: oneOf(source.particleCrawlerSkin, CRAWLER_SKINS) ?? base.particleCrawlerSkin,
    particleCrawlerPattern: oneOf(source.particleCrawlerPattern, CRAWLER_PATTERNS) ?? base.particleCrawlerPattern,
    particleCrawlerSquirm: booleanValue(source.particleCrawlerSquirm, base.particleCrawlerSquirm),
    particleCrawl: rangeValue(source.particleCrawl, base.particleCrawl, SETTING_RANGES.particleCrawl),
    particleCrawlWander: oneOf(source.particleCrawlWander, CRAWL_WANDERS) ?? base.particleCrawlWander,
    particleCrawlTurns: booleanValue(source.particleCrawlTurns, base.particleCrawlTurns),
    particleCrawlerWave: oneOf(source.particleCrawlerWave, CRAWLER_WAVES) ?? base.particleCrawlerWave,
    particleCrawlSway: oneOf(source.particleCrawlSway, CRAWL_SWAYS) ?? base.particleCrawlSway,
    particleCrawlPulse: booleanValue(source.particleCrawlPulse, base.particleCrawlPulse),
    particleResistance: oneOf(source.particleResistance, DOT_RESISTANCES) ?? base.particleResistance,
    particleShapeTurn: shapeTurnValue(source.particleShapeTurn, base.particleShapeTurn),
    // `Turn time` (2026-12-17): presets from before it turn at once.
    particleTurnTime: rangeValue(source.particleTurnTime, base.particleTurnTime, SETTING_RANGES.particleTurnTime),
    particleKeel: rangeValue(source.particleKeel, base.particleKeel, SETTING_RANGES.particleKeel),
    particleWeave: booleanValue(source.particleWeave, base.particleWeave),
    particleWeaveTurn: rangeValue(source.particleWeaveTurn, base.particleWeaveTurn, SETTING_RANGES.particleWeaveTurn),
    particleWeaveSight: rangeValue(source.particleWeaveSight, base.particleWeaveSight, SETTING_RANGES.particleWeaveSight),
    particleShapeCurve: rangeValue(source.particleShapeCurve, base.particleShapeCurve, FX_RANGES.curve),
    particleShapeOpacity: rangeValue(source.particleShapeOpacity, base.particleShapeOpacity, FX_RANGES.particleShapeOpacity),
    particleFxRays: booleanValue(source.particleFxRays, base.particleFxRays),
    particleFxRaysTurn: booleanValue(source.particleFxRaysTurn, base.particleFxRaysTurn),
    particleFxRaysCurve: rangeValue(source.particleFxRaysCurve, base.particleFxRaysCurve, FX_RANGES.curve),
    particleFxTrail: booleanValue(source.particleFxTrail, base.particleFxTrail),
    particleFxTrailOpacity: rangeValue(
      source.particleFxTrailOpacity,
      base.particleFxTrailOpacity,
      FX_RANGES.trailOpacity,
    ),
    particleFxTrailLength: rangeValue(
      source.particleFxTrailLength,
      base.particleFxTrailLength,
      FX_RANGES.trailLength,
    ),
    particleFxAfterglow: booleanValue(source.particleFxAfterglow, base.particleFxAfterglow),
    particleFxAfterglowStrength: rangeValue(
      source.particleFxAfterglowStrength,
      base.particleFxAfterglowStrength,
      FX_RANGES.afterglowStrength,
    ),
    particleFxAfterglowLength: rangeValue(
      source.particleFxAfterglowLength,
      base.particleFxAfterglowLength,
      FX_RANGES.afterglowLength,
    ),
    // The dots' `Skin`, `Skin color`, `Gloss` (2026-12-06): presets from
    // before them load `Plain`, `Palette`, gloss on.
    particleSkin: oneOf(source.particleSkin, PARTICLE_SKIN_CHOICES) ?? base.particleSkin,
    particleSkinColor: oneOf(source.particleSkinColor, PARTICLE_SKIN_COLORS) ?? base.particleSkinColor,
    particleSkinGloss: oneOf(source.particleSkinGloss, ['on', 'off'] as const) ?? base.particleSkinGloss,
    particleSkinGlass: rangeValue(source.particleSkinGlass, base.particleSkinGlass, SETTING_RANGES.particleSkinGlass),
    // The fish's `Skin` and its coats (2026-12-17): presets from before them
    // load `Plain`.
    particleFishSkin: oneOf(source.particleFishSkin, FISH_SKINS) ?? base.particleFishSkin,
    particleKoi: typeof source.particleKoi === 'string' ? storedKoi(koiCoats(source.particleKoi)) : base.particleKoi,
    // The Ball fish's `Skin` and its one coat (2026-12-23): presets from
    // before them load `Plain`; an unknown coat loads `Kohaku`.
    ballFishSkin: oneOf(source.ballFishSkin, FISH_SKINS) ?? base.ballFishSkin,
    ballKoi: typeof source.ballKoi === 'string' ? ballKoiCoat(source.ballKoi) : base.ballKoi,
    // `Skin` (2026-12-05): presets from before it load `Plain` (`off`).
    ballSkin: oneOf(source.ballSkin, BALL_SKIN_CHOICES) ?? base.ballSkin,
    // The Ball's `Skin` colours and `Gloss` (2026-12-06): presets from before
    // them load `Own colors`, gloss on: today's look.
    ballSkinColor: oneOf(source.ballSkinColor, PARTICLE_SKIN_COLORS) ?? base.ballSkinColor,
    ballSkinGloss: oneOf(source.ballSkinGloss, ['on', 'off'] as const) ?? base.ballSkinGloss,
    // `Crawler` for the Ball (2026-12-25): presets from before it load the
    // defaults, which change nothing while the shape is another.
    ballShape: oneOf(source.ballShape, BALL_SHAPES) ?? base.ballShape,
    ballCrawlerBuild: oneOf(source.ballCrawlerBuild, CRAWLER_BUILDS) ?? base.ballCrawlerBuild,
    ballCrawlerSkin: oneOf(source.ballCrawlerSkin, CRAWLER_SKINS) ?? base.ballCrawlerSkin,
    ballCrawlerPattern: oneOf(source.ballCrawlerPattern, CRAWLER_PATTERNS) ?? base.ballCrawlerPattern,
    ballCrawlerSquirm: booleanValue(source.ballCrawlerSquirm, base.ballCrawlerSquirm),
    ballCrawlerWave: oneOf(source.ballCrawlerWave, CRAWLER_WAVES) ?? base.ballCrawlerWave,
    ballShapeTurn: shapeTurnValue(source.ballShapeTurn, base.ballShapeTurn),
    ballShapeCurve: rangeValue(source.ballShapeCurve, base.ballShapeCurve, FX_RANGES.curve),
    ballShapeOpacity: rangeValue(source.ballShapeOpacity, base.ballShapeOpacity, FX_RANGES.ballShapeOpacity),
    ballFxRays: booleanValue(source.ballFxRays, base.ballFxRays),
    ballFxRaysTurn: booleanValue(source.ballFxRaysTurn, base.ballFxRaysTurn),
    ballFxRaysCurve: rangeValue(source.ballFxRaysCurve, base.ballFxRaysCurve, FX_RANGES.curve),
    ballFxTrail: booleanValue(source.ballFxTrail, base.ballFxTrail),
    ballFxTrailOpacity: rangeValue(
      source.ballFxTrailOpacity,
      base.ballFxTrailOpacity,
      FX_RANGES.trailOpacity,
    ),
    ballFxTrailLength: rangeValue(
      source.ballFxTrailLength,
      base.ballFxTrailLength,
      FX_RANGES.trailLength,
    ),
    ballFxAfterglow: booleanValue(source.ballFxAfterglow, base.ballFxAfterglow),
    ballFxAfterglowStrength: rangeValue(
      source.ballFxAfterglowStrength,
      base.ballFxAfterglowStrength,
      FX_RANGES.afterglowStrength,
    ),
    ballFxAfterglowLength: rangeValue(
      source.ballFxAfterglowLength,
      base.ballFxAfterglowLength,
      FX_RANGES.afterglowLength,
    ),
  };

  if (Object.prototype.hasOwnProperty.call(source, 'pinnedGroup')) {
    normalized.pinnedGroup = pinnedGroupValue(source.pinnedGroup);
  }

  if (Array.isArray(source.myPanelItems)) {
    normalized.myPanelItems = myPanelItemsValue(source.myPanelItems);
  }

  if (Array.isArray(source.snapshots)) {
    const slots = snapshotSlotsField(snapshotSlotsValue(source.snapshots));
    if (slots) {
      normalized.snapshots = slots;
    }
  }

  if (source.snapPinned === true) {
    normalized.snapPinned = true;
  }

  return normalized;
}

// Each slot is read like a preset's own settings, so a bad value falls back to
// the default. A slot never carries a pin, rows or snapshots of its own.
function snapshotSlotsValue(values: readonly unknown[]): PresetSnapshotSlots {
  return emptySnapshotSlots().map((_, index) => {
    const value = values[index];
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }
    const {
      pinnedGroup: _pinnedGroup,
      myPanelItems: _myPanelItems,
      snapshots: _snapshots,
      snapPinned: _snapPinned,
      ...snapshot
    } = normalizePresetSettings({ ...(value as object), snapshots: undefined });
    return snapshot;
  });
}

// Only the list's shape is checked here. Which ids exist is known to the app,
// which skips unknown rows when the preset is applied.
function myPanelItemsValue(values: readonly unknown[]) {
  const items: string[] = [];
  for (const value of values) {
    if (
      typeof value === 'string'
      && !items.includes(value)
      && items.length < PRESET_MY_PANEL_MAX_ITEMS
    ) {
      items.push(value);
    }
  }
  return items;
}

export function sanitizePresetName(name: unknown, index: number) {
  if (typeof name !== 'string') {
    return `User ${index + 1}`;
  }

  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, PRESET_NAME_MAX_LENGTH) : `User ${index + 1}`;
}

function sanitizeFormationLabel(label: unknown) {
  if (typeof label !== 'string') {
    return null;
  }

  const trimmed = label.trim();
  return trimmed ? trimmed.slice(0, 40) : null;
}

// `Spin by hand`, or what older presets stored in its place: `Spin grip`
// (schema 16) on loads as on, and so does any way of the branch-only
// `ballSpinInput` but `off` (user, 2026-12-03). The new key wins.
function ballSpinByHandValue(source: {
  ballSpinByHand?: unknown;
  ballSpinGrip?: unknown;
  ballSpinInput?: unknown;
}) {
  if (typeof source.ballSpinByHand === 'boolean') {
    return source.ballSpinByHand;
  }
  const input = oneOf(source.ballSpinInput, ['off', 'pivot', 'spinFlick', 'twist']);
  if (input) {
    return input !== 'off';
  }
  return typeof source.ballSpinGrip === 'boolean' ? source.ballSpinGrip : null;
}

// `Motor`, or for presets from before it (2026-12-04): connected exactly when
// `Spin drive` was not 0, since 0 then meant no motor. Old presets behave as
// before. The new key wins.
function ballSpinMotorValue(source: { ballSpinMotor?: unknown; ballSpinDrive?: unknown }) {
  if (typeof source.ballSpinMotor === 'boolean') {
    return source.ballSpinMotor;
  }
  if (typeof source.ballSpinDrive === 'number' && Number.isFinite(source.ballSpinDrive)) {
    return source.ballSpinDrive !== 0;
  }
  return null;
}

function oneOf<T extends string>(value: unknown, choices: readonly T[]) {
  return choices.includes(value as T) ? (value as T) : null;
}

function normalizeBallPalette(value: unknown): BallPalette | null {
  const direct = oneOf(value, BALL_PALETTES);
  if (direct) {
    return direct;
  }

  switch (value) {
    case 'black-hole':
      return 'black';
    case 'calm-blue':
      return 'blue';
    case 'solar-yellow':
      return 'yellow';
    case 'red-core':
      return 'red';
    case 'pink-glow':
      return 'pink';
    case 'white-star':
      return 'white';
    default:
      return null;
  }
}

// `none` (removed in round 10) and unknown shapes fall back to the default.

// A former `Sound Len.` as a `Release`: the old voice rose for 1 ms (or all
// of a shorter length) and fell to silence for the rest, so the fall of an
// old preset is its length less 1 ms. Lengths under 2 ms read 1 ms, the
// shortest `Release`.
export function releaseFromSoundLength(lengthMs: unknown): number {
  const length = rangeValue(lengthMs, 150, SETTING_RANGES.audioDurationMs);
  return rangeValue(length - Math.min(1, length), 1, SETTING_RANGES.audioReleaseMs);
}

// A voice's `Release`: its own value, else its former `Sound Len.`, else
// the shared one of the oldest presets.
function releaseValue(release: unknown, soundLength: unknown, fallback: number) {
  if (typeof release === 'number' && Number.isFinite(release)) {
    return rangeValue(release, fallback, SETTING_RANGES.audioReleaseMs);
  }
  return typeof soundLength === 'number' && Number.isFinite(soundLength)
    ? releaseFromSoundLength(soundLength)
    : fallback;
}

function rangeValue(value: unknown, fallback: number, range: readonly [number, number]) {
  return finiteNumberInRange(value, fallback, range[0], range[1]);
}

// A voice's `Volume`, on its slider's grid (whole decibels or `Off`).
function volumeValue(value: unknown, fallback: number) {
  return normalizeVolume(rangeValue(value, fallback, SETTING_RANGES.audioVolume));
}

// Shape `Turn` was a boolean before `Spin` existed: true meant `motion`.
export function shapeTurnValue(value: unknown, fallback: ShapeTurn): ShapeTurn {
  if (typeof value === 'boolean') {
    return value ? 'motion' : 'off';
  }
  return SHAPE_TURNS.includes(value as ShapeTurn) ? (value as ShapeTurn) : fallback;
}

function booleanValue(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback;
}

function pinnedGroupValue(value: unknown): PresetPinnedGroup {
  return value === null || PINNED_GROUPS.includes(value as (typeof PINNED_GROUPS)[number])
    ? (value as PresetPinnedGroup)
    : null;
}

function finiteNumber(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function finiteNumberInRange(value: unknown, fallback: number, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.max(min, Math.min(value, max));
}

function isPresetExportLike(value: unknown): value is { presets: unknown[]; working?: unknown } {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Partial<PresetExportFile>;
  return candidate.kind === EXPORT_KIND && Array.isArray(candidate.presets);
}
