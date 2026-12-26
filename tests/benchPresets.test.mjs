import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BENCH_DESIGN_VIEWPORT,
  BENCH_PRESETS,
  benchIdFromParams,
  benchPresetForValue,
  benchCountFromParams,
  benchPresetFor,
  benchPresetValue,
  factoryBenchFromParams,
  setBenchCrawlerFromParams,
} from '../.test-build/sim/benchPresets.js';
import {
  designViewportForPresetValue,
  presetStartForValue,
  presetExportName,
  presetSettingsForValue,
} from '../.test-build/app/presetValues.js';
import { presetBrowseOrder } from '../.test-build/app/frontPresetBar.js';
import { FACTORY_PRESETS, FACTORY_PRESET_COUNT } from '../.test-build/sim/presets.js';
import { DEFAULT_PRESET_START } from '../.test-build/sim/presetStart.js';

const byId = (id) => BENCH_PRESETS.find((preset) => preset.id === id);

const COUNTS = { A: 1000, B: 1000, C: 1000, D: 1000, E: 2000, G: 5000, H: 30, I: 5000, J: 500, K: 2000, L: 5000, M: 30, N: 100, O: 200, P: 500, Q: 200, R: 200 };

test('bench presets define the agreed scenes (E is the 2000-dot crowd)', () => {
  assert.deepEqual(BENCH_PRESETS.map((preset) => preset.id), ['A', 'B', 'C', 'D', 'E', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R']);
  for (const preset of BENCH_PRESETS) {
    assert.equal(preset.settings.particleCount, COUNTS[preset.id]);
    assert.equal(preset.settings.pinnedGroup, null);
    assert.ok(preset.name.startsWith('⏱ '));
  }

  assert.equal(byId('A').settings.collisionMode, 'collision-physical');
  assert.equal(byId('A').settings.gravityMode, 'none');
  assert.equal(byId('A').settings.particleRadius, 4);

  assert.equal(byId('B').settings.collisionMode, 'independence-overlapping');
  assert.equal(byId('B').settings.gravityMode, 'gravity');
  assert.equal(byId('B').settings.gravityStrength, 3);
  assert.equal(byId('B').settings.particleRadius, 8);

  assert.equal(byId('E').settings.collisionMode, 'collision-physical');
  assert.equal(byId('E').settings.gravityMode, 'gravity');
  assert.equal(byId('E').settings.gravityStrength, 3);

  assert.equal(byId('C').settings.collisionMode, 'independence-overlapping');
  assert.equal(byId('C').settings.gravityMode, 'none');
  assert.equal(byId('C').settings.particleRadius, 16);
  assert.equal(byId('C').settings.particleRimWidth, 50);

  assert.equal(byId('D').settings.collisionMode, 'collision-physical');
  assert.equal(byId('D').settings.gravityMode, 'gravity');
  assert.equal(byId('D').settings.gravityStrength, 1);
  assert.equal(byId('D').settings.particleRadius, 4);
});

test('bench presets stay out of the factory list and front bar browsing', () => {
  assert.equal(FACTORY_PRESETS.length, FACTORY_PRESET_COUNT);
  assert.ok(FACTORY_PRESETS.every((preset) => !preset.name.includes('⏱')));
  assert.ok(presetBrowseOrder([]).every((value) => !value.startsWith('bench:')));
});

test('bench select values resolve settings, name and the fixed design screen', () => {
  const value = benchPresetValue('B');
  assert.equal(value, 'bench:B');
  assert.equal(benchPresetForValue(value), byId('B'));
  assert.equal(benchPresetForValue('bench:Z'), undefined);
  assert.equal(benchPresetForValue('factory:B'), undefined);

  assert.deepEqual(presetSettingsForValue(value, []), byId('B').settings);
  assert.equal(presetExportName(value, []), '⏱ B Physics gathered');
  assert.deepEqual(designViewportForPresetValue(value, []), BENCH_DESIGN_VIEWPORT);
  assert.deepEqual(BENCH_DESIGN_VIEWPORT, { width: 360, height: 800 });
  assert.deepEqual(presetStartForValue(value, []), DEFAULT_PRESET_START);
});

test('bench query parameter accepts known ids case-insensitively', () => {
  const id = (search) => benchIdFromParams(new URLSearchParams(search));
  assert.equal(id('?bench=B'), 'B');
  assert.equal(id('?bench=c'), 'C');
  assert.equal(id('?bench=%20d%20'), 'D');
  assert.equal(id('?bench=g'), 'G');
  assert.equal(id('?bench=F'), null);
  assert.equal(id('?bench='), null);
  assert.equal(id(''), null);
});

test('?bench=F09 picks a factory preset to measure as it ships', () => {
  const pick = (search) => factoryBenchFromParams(new URLSearchParams(search));
  assert.deepEqual(pick('?bench=F09'), { label: 'F09', value: `factory:${FACTORY_PRESETS[8].id}` });
  assert.deepEqual(pick('?bench=f9'), { label: 'F09', value: `factory:${FACTORY_PRESETS[8].id}` });
  assert.equal(pick(`?bench=F${FACTORY_PRESET_COUNT}`)?.label, `F${FACTORY_PRESET_COUNT}`);
  assert.equal(pick(`?bench=F${FACTORY_PRESET_COUNT + 1}`), null);
  assert.equal(pick('?bench=F0'), null);
  assert.equal(pick('?bench=B'), null);
  assert.equal(pick(''), null);
});

test('benches G, H and I gather in Snap 1 and enter Physical collision in Snap 2', () => {
  for (const id of ['G', 'H', 'I']) {
    const { settings } = byId(id);
    assert.equal(settings.collisionMode, 'independence-overlapping');
    assert.equal(settings.snapPinned, true);
    assert.equal(settings.snapshots.length, 4);
    const [gather, enter, empty3, empty4] = settings.snapshots;
    assert.equal(gather.collisionMode, 'independence-overlapping');
    assert.equal(enter.collisionMode, 'collision-physical');
    assert.equal(empty3, null);
    assert.equal(empty4, null);
    // The two slots differ in the model only, and Snap 1 is the bench itself.
    assert.deepEqual({ ...enter, collisionMode: gather.collisionMode }, gather);
    assert.equal(gather.particleCount, settings.particleCount);
  }
  assert.equal(byId('G').start, undefined);
  assert.equal(byId('G').settings.gravityStrength, 100);
  assert.equal(byId('G').settings.particleRadius, 3);
  assert.equal(byId('I').settings.gravityStrength, 3);
  assert.equal(byId('I').settings.particleRadius, 8);
});

test('benches J, K, L draw 500, 2000 and 5000 default-size dots with light physics', () => {
  for (const [id, count] of [['J', 500], ['K', 2000], ['L', 5000]]) {
    const { settings } = byId(id);
    assert.equal(settings.particleCount, count);
    assert.equal(settings.particleRadius, 8);
    assert.equal(settings.collisionMode, 'independence-overlapping');
    assert.equal(settings.gravityMode, 'none');
  }
});

test('benches M, N, O, P are the crawler scene with 30, 100, 200 and 500 slender larvae', () => {
  for (const [id, count] of [['M', 30], ['N', 100], ['O', 200], ['P', 500]]) {
    const { settings } = byId(id);
    assert.equal(settings.particleShape, 'crawler');
    assert.equal(settings.particleCrawlerBuild, 'slender');
    assert.equal(settings.particleCrawlerSkin, 'larva');
    assert.equal(settings.particleCount, count);
    assert.equal(settings.collisionMode, 'independence-overlapping');
    assert.equal(settings.gravityMode, 'none');
  }
});

test('bench H lays a heavy spiral row and carries its start', () => {
  const value = benchPresetValue('H');
  const { settings } = byId('H');
  assert.equal(settings.collisionMode, 'independence-overlapping');
  assert.equal(settings.gravityMode, 'none');
  assert.equal(settings.particleMass, 100);
  assert.equal(settings.controlBallMass, 0.1);
  assert.equal(settings.contactRestitution, 0);
  assert.equal(settings.snapshots[1].collisionMode, 'collision-physical');
  assert.deepEqual(presetStartForValue(value, []), {
    formation: 'spiral', ballX: 50, ballY: 40, ballSpeed: 0, particleSpeed: 0,
  });
  assert.deepEqual(presetStartForValue(benchPresetValue('B'), []), DEFAULT_PRESET_START);
});

// Spec `Proposed: 500 crawlers`, item 1: `Thread` measured past its cap.
test('bench Q is Thread at its cap, and ?benchcount= sets the crawler benches\' count', () => {
  assert.equal(byId('Q').settings.particleCrawlerBuild, 'thread');
  assert.equal(byId('P').settings.particleCrawlerBuild, 'slender');
  assert.equal(benchCountFromParams(new URLSearchParams('benchcount=300')), 300);
  for (const bad of ['', 'benchcount=0', 'benchcount=1001', 'benchcount=2.5', 'benchcount=-3', 'benchcount=abc']) {
    assert.equal(benchCountFromParams(new URLSearchParams(bad)), null, bad);
  }
  setBenchCrawlerFromParams(new URLSearchParams('benchcount=250&benchskin=snake'));
  assert.equal(benchPresetFor('Q').settings.particleCount, 250);
  assert.equal(benchPresetFor('Q').settings.particleCrawlerSkin, 'snake');
  assert.equal(benchPresetFor('B').settings.particleCount, 1000);
  setBenchCrawlerFromParams(new URLSearchParams(''));
  assert.equal(benchPresetFor('Q').settings.particleCount, 200);
});

// Spec `Proposed: the rings cut out on the GPU`: the phone's scene.
test('bench R is 200 Long crawlers in Plain rings', () => {
  const r = byId('R').settings;
  assert.equal(r.particleCount, 200);
  assert.equal(r.particleCrawlerBuild, 'long');
  assert.equal(r.particleCrawlerSkin, 'plain');
  assert.equal(r.particleRimWidth, 50);
});
