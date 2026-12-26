import {
  FACTORY_PRESETS,
  emptySnapshotSlots,
  presetFromSettings,
  presetSnapshotFromSettings,
  type PresetSettings,
} from './presets';
import type { PresetStart } from './presetStart';
import { CRAWLER_SKINS, DEFAULT_SETTINGS, SETTING_RANGES, type CrawlerBuild, type CrawlerSkin } from './settings';
import type { Viewport } from './viewScale';

// Fixed scenes for the `?dbg=perf` profile. They are not factory presets: they
// appear only in perf runs and never reach the front preset bar or the
// public preset list. See `Proposed Performance Bench Presets` in the spec.

// `F` is taken by `?bench=F09` (factory presets), so the list skips it.
export type BenchId = 'A' | 'B' | 'C' | 'D' | 'E' | 'G' | 'H' | 'I' | 'J' | 'K' | 'L' | 'M' | 'N' | 'O' | 'P' | 'Q' | 'R';

export type BenchPreset = {
  id: BenchId;
  name: string;
  settings: PresetSettings;
  // Only for benches that need a formation; the others use the default start.
  start?: PresetStart;
};

// Every device runs the same world, so physics numbers compare across devices.
export const BENCH_DESIGN_VIEWPORT: Viewport = { width: 360, height: 800 };

const BENCH_BASE = presetFromSettings(DEFAULT_SETTINGS, null);

type BenchSettings = Partial<Omit<PresetSettings, 'snapshots' | 'snapPinned'>>;

function benchPreset(
  id: BenchId,
  name: string,
  settings: BenchSettings,
  options: { start?: PresetStart; snaps?: readonly BenchSettings[] } = {},
): BenchPreset {
  const preset: BenchPreset = { id, name, settings: { ...BENCH_BASE, ...settings } };
  if (options.snaps) {
    // Snap slots differ from the bench in the listed values only, and the Snap
    // panel is pinned so one tap switches between them.
    const slots = emptySnapshotSlots();
    options.snaps.forEach((snap, index) => {
      slots[index] = presetSnapshotFromSettings({ ...DEFAULT_SETTINGS, ...preset.settings, ...snap });
    });
    preset.settings = { ...preset.settings, snapshots: slots, snapPinned: true };
  }
  if (options.start) {
    preset.start = { ...options.start };
  }
  return preset;
}

// Each pair below gathers a crowd in Snap 1 (`Independent overlap`) and enters
// `Physical collision` in Snap 2, so one tap starts the entry.
function entrySnaps(gather: BenchSettings): readonly BenchSettings[] {
  return [gather, { ...gather, collisionMode: 'collision-physical' }];
}

// Bench G: the scene where `?physfps=` shows. Small dots pulled hard onto the
// Ball fill the physics time limit (2026-11-21 records used 10000 dots; 5000
// show the same on the PC, 2026-11-28).
const BENCH_G_GATHER: BenchSettings = {
  collisionMode: 'independence-overlapping',
  gravityMode: 'gravity',
  gravityStrength: SETTING_RANGES.gravityStrength[1],
  particleCount: 5000,
  particleRadius: 3,
  particleRimWidth: 100,
};

// Bench I: the scene where `?entry=held` shows without stalling the page:
// bench B's crowd at 5000 dots. (In bench G, `held` takes seconds per step.)
const BENCH_I_GATHER: BenchSettings = {
  collisionMode: 'independence-overlapping',
  gravityMode: 'gravity',
  gravityStrength: 3,
  particleCount: 5000,
  particleRadius: 8,
  particleRimWidth: 100,
};

// Bench H: a row of heavy, damped dots on a spiral, played by dragging a light
// Ball along it, where `?bc=` shows. Modelled on the physics of the user's
// preset Spiral metalphone (2026-11-25); look and sound stay at the defaults.
const BENCH_H_ROW: BenchSettings = {
  collisionMode: 'independence-overlapping',
  gravityMode: 'none',
  particleCount: 30,
  particleRadius: 13,
  particleMass: 100,
  particleLinearDamping: 83,
  particleRimWidth: 100,
  contactRestitution: 0,
  particleFriction: 1,
  controlBallRadius: 27,
  controlBallMass: 0.1,
  controlBallFriction: 1,
  controlBallLinearDamping: 0,
};

// Benches J, K, L: the cost of drawing the dots, for the marble skins
// (`?pskin=`, spec `Proposed: marble for the dots`, item 6). The default
// dot size, spread out with no field, so physics stays light and the frame
// time shows mostly the drawing. Run each with and without `?pskin=`.
function dotDrawing(particleCount: number): BenchSettings {
  return {
    collisionMode: 'independence-overlapping',
    gravityMode: 'none',
    particleCount,
    particleRadius: 8,
    particleRimWidth: 100,
  };
}

// Benches M, N, O, P: the crawlers of `?fx=crawler` (slender larvae,
// overlapping, no field), 30, 100, 200 and 500 of them (P: the count cap,
// spec `Proposed: 500 crawlers`). M and N are the counts at
// which the user saw 20 to 60 and 20 to 30 fps on the phone (2026-12-23); O
// keeps a phone below 60 fps, where frame times compare (below the frame
// budget a phone lowers its clock, and lighter work can show longer times).
function crawlerCrowd(particleCount: number, particleCrawlerBuild: CrawlerBuild = 'slender'): BenchSettings {
  return {
    controlBallMode: 'touch',
    particleShape: 'crawler',
    particleCrawlerBuild,
    particleCrawlerSkin: 'larva',
    particleCount,
    particleRadius: 10,
    particleSizeSpread: 0,
    particleLinearDamping: 0,
    particleCrawl: 20,
    particleCrawlWander: 'normal',
    particleCrawlTurns: true,
    particleResistance: 'head',
    particleWeave: false,
    collisionMode: 'independence-overlapping',
    gravityMode: 'none',
    tiltMode: 'off',
  };
}

export const BENCH_PRESETS: readonly BenchPreset[] = [
  benchPreset('A', '⏱ A Render spread', {
    collisionMode: 'collision-physical',
    gravityMode: 'none',
    particleCount: 1000,
    particleRadius: 4,
    particleRimWidth: 100,
  }),
  benchPreset('B', '⏱ B Physics gathered', {
    collisionMode: 'independence-overlapping',
    gravityMode: 'gravity',
    gravityStrength: 3,
    particleCount: 1000,
    particleRadius: 8,
    particleRimWidth: 100,
  }),
  benchPreset('C', '⏱ C Stroke render', {
    collisionMode: 'independence-overlapping',
    gravityMode: 'none',
    particleCount: 1000,
    particleRadius: 16,
    particleRimWidth: 50,
  }),
  benchPreset('D', '⏱ D Physical gathered', {
    collisionMode: 'collision-physical',
    gravityMode: 'gravity',
    gravityStrength: 1,
    particleCount: 1000,
    particleRadius: 4,
    particleRimWidth: 100,
  }),
  // Dense gathering around the Ball with real collisions (2026-11-18): the
  // stutter users see on PC and phones when Gravity packs a crowd.
  benchPreset('E', '⏱ E Physical crowd', {
    collisionMode: 'collision-physical',
    gravityMode: 'gravity',
    gravityStrength: 3,
    particleCount: 2000,
    particleRadius: 4,
    particleRimWidth: 100,
  }),
  benchPreset('G', '⏱ G Physical time limit', BENCH_G_GATHER, { snaps: entrySnaps(BENCH_G_GATHER) }),
  benchPreset('H', '⏱ H Spiral row', BENCH_H_ROW, {
    start: { formation: 'spiral', ballX: 50, ballY: 40, ballSpeed: 0, particleSpeed: 0 },
    snaps: entrySnaps(BENCH_H_ROW),
  }),
  benchPreset('I', '⏱ I Physical entry', BENCH_I_GATHER, { snaps: entrySnaps(BENCH_I_GATHER) }),
  benchPreset('J', '⏱ J Dots drawn 500', dotDrawing(500)),
  benchPreset('K', '⏱ K Dots drawn 2000', dotDrawing(2000)),
  benchPreset('L', '⏱ L Dots drawn 5000', dotDrawing(5000)),
  benchPreset('M', '⏱ M Crawlers 30', crawlerCrowd(30)),
  benchPreset('N', '⏱ N Crawlers 100', crawlerCrowd(100)),
  benchPreset('O', '⏱ O Crawlers 200', crawlerCrowd(200)),
  benchPreset('P', '⏱ P Crawlers 500', crawlerCrowd(500)),
  // 200 `Thread` (a phone below 60 fps, where frame times compare; the
  // count from `?benchcount=` for other counts);
  // `Size` 7 as in the user's heavy scene of 2026-12-27 (at 10 a thread is
  // 260 px long, the bench world packed far past use).
  benchPreset('Q', '⏱ Q Thread 200', { ...crawlerCrowd(200, 'thread'), particleRadius: 7 }),
  // 200 `Long` in `Plain` rings (`Rim %` 50), each ring's inside cut out:
  // the user's phone scene of 2026-12-27 (16 fps on the canvas; spec
  // `Proposed: the rings cut out on the GPU`).
  benchPreset('R', '⏱ R Rings 200', { ...crawlerCrowd(200, 'long'), particleCrawlerSkin: 'plain', particleRimWidth: 50 }),
];

// `?benchskin=<skin>` (measuring only): the crawler benches M to P run
// with that `Skin` instead of `Larva` (spec `Proposed: `Caterpillar`,
// `Snake` and `Parasite` drawn on the GPU`). The overlay's `crawler=` part
// names the skin.
let benchCrawlerSkin: CrawlerSkin | null = null;

// `?benchcount=<n>` (measuring only, 1 to `BENCH_COUNT_MOST`): the crawler
// benches M to Q with n crawlers; the page lifts the crawlers' count cap to
// n (`setCrawlerCapProbe`), so `Thread` can be measured past its cap (spec
// `Proposed: 500 crawlers`, item 1).
export const BENCH_COUNT_MOST = 1000;
let benchCrawlerCount: number | null = null;

export function setBenchCrawlerFromParams(params: URLSearchParams) {
  const value = params.get('benchskin')?.trim().toLowerCase() ?? '';
  benchCrawlerSkin = (CRAWLER_SKINS as readonly string[]).includes(value) ? value as CrawlerSkin : null;
  benchCrawlerCount = benchCountFromParams(params);
}

// The count `?benchcount=` asks for; null when missing or out of range.
export function benchCountFromParams(params: URLSearchParams): number | null {
  const text = params.get('benchcount')?.trim() ?? '';
  if (!/^\d{1,4}$/.test(text)) return null;
  const count = Number(text);
  return count >= 1 && count <= BENCH_COUNT_MOST ? count : null;
}

export function benchPresetFor(id: string) {
  const preset = BENCH_PRESETS.find((item) => item.id === id);
  if (!preset || preset.settings.particleShape !== 'crawler' || (!benchCrawlerSkin && benchCrawlerCount === null)) return preset;
  return {
    ...preset,
    settings: {
      ...preset.settings,
      ...(benchCrawlerSkin ? { particleCrawlerSkin: benchCrawlerSkin } : {}),
      ...(benchCrawlerCount !== null ? { particleCount: benchCrawlerCount } : {}),
    },
  };
}

export function benchPresetValue(id: BenchId) {
  return `bench:${id}`;
}

// `bench:<id>` select values; undefined for everything else.
export function benchPresetForValue(value: string) {
  return value.startsWith('bench:') ? benchPresetFor(value.slice('bench:'.length)) : undefined;
}

// `?bench=B` (case-insensitive); null when missing or unknown.
export function benchIdFromParams(params: URLSearchParams): BenchId | null {
  const id = params.get('bench')?.trim().toUpperCase() ?? '';
  return benchPresetFor(id)?.id ?? null;
}

// `?bench=F09` measures a factory preset as it ships (its own design screen and
// start), for real-use scenes next to the fixed benches. Null when the number
// is missing or out of range.
export function factoryBenchFromParams(params: URLSearchParams): { label: string; value: string } | null {
  const match = /^F(\d{1,3})$/.exec(params.get('bench')?.trim().toUpperCase() ?? '');
  if (!match) {
    return null;
  }
  const number = Number(match[1]);
  const preset = FACTORY_PRESETS[number - 1];
  return preset ? { label: `F${String(number).padStart(2, '0')}`, value: `factory:${preset.id}` } : null;
}
