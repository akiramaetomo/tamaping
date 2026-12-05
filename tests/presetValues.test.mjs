import test from 'node:test';
import assert from 'node:assert/strict';

import { effectivePresetMessageText } from '../.test-build/app/messageFormation.js';
import { DEFAULT_PRESET_START } from '../.test-build/sim/presetStart.js';
import {
  designViewportForPresetValue,
  presetStartForValue,
  presetEditOutcome,
  presetExportFilename,
  presetExportName,
  presetFormationLabel,
  presetMessageText,
  presetSettingsEqual,
  presetSettingsForValue,
} from '../.test-build/app/presetValues.js';
import { FACTORY_PRESETS, presetFromSettings } from '../.test-build/sim/presets.js';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { DEFAULT_DESIGN_VIEWPORT } from '../.test-build/sim/viewScale.js';

test('export file names carry the local date with padded month and day', () => {
  assert.equal(
    presetExportFilename('dotping-user-presets', new Date(2026, 10, 5, 23, 59)),
    'dotping-user-presets-2026-11-05.json',
  );
  assert.equal(
    presetExportFilename('dotping-current-preset', new Date(2027, 0, 9, 0, 1)),
    'dotping-current-preset-2027-01-09.json',
  );
});

const factory = FACTORY_PRESETS[0];
const userSettings = presetFromSettings({ ...DEFAULT_SETTINGS, particleCount: 240 }, 'my');
const userPresets = [
  null,
  { name: 'Mine', formationLabel: 'HELLO', designViewport: { width: 1280, height: 720 }, settings: userSettings },
  { name: 'Plain', settings: userSettings },
];

test('preset values resolve factory, user, empty, and custom selections', () => {
  const factoryValue = `factory:${factory.id}`;

  assert.equal(
    presetFormationLabel(factoryValue, userPresets),
    effectivePresetMessageText(factory.name, factory.formationLabel),
  );
  assert.equal(presetFormationLabel('user:1', userPresets), 'HELLO');
  assert.equal(presetFormationLabel('user:2', userPresets), 'Plain');
  assert.equal(presetFormationLabel('custom', userPresets), null);
  assert.equal(presetMessageText('custom', userPresets), 'Custom');
  assert.equal(presetMessageText('user:1', userPresets), 'HELLO');

  assert.equal(presetExportName(factoryValue, userPresets), factory.name);
  assert.equal(presetExportName('user:2', userPresets), 'Plain');
  assert.equal(presetExportName('user:0', userPresets), 'Current');
  assert.equal(presetExportName('custom', userPresets), 'Current');

  assert.equal(presetSettingsForValue(factoryValue, userPresets), factory.settings);
  assert.equal(presetSettingsForValue('user:1', userPresets), userSettings);
  assert.equal(presetSettingsForValue('user:0', userPresets), null);
  assert.equal(presetSettingsForValue('factory:missing', userPresets), null);
  assert.equal(presetSettingsForValue('custom', userPresets), null);
});

test('design viewport comes from presets that recorded one', () => {
  assert.deepEqual(designViewportForPresetValue('user:1', userPresets), { width: 1280, height: 720 });
  assert.equal(designViewportForPresetValue('user:2', userPresets), DEFAULT_DESIGN_VIEWPORT);
  assert.equal(designViewportForPresetValue('user:0', userPresets), DEFAULT_DESIGN_VIEWPORT);
  // Factory presets carry their own design screen, as user presets do.
  const square = FACTORY_PRESETS.find((preset) => preset.designViewport?.width === 537);
  assert.deepEqual(designViewportForPresetValue(`factory:${square.id}`, userPresets), { width: 537, height: 537 });
  const unrecorded = FACTORY_PRESETS.find((preset) => !preset.designViewport);
  assert.equal(
    designViewportForPresetValue(`factory:${unrecorded.id}`, userPresets),
    DEFAULT_DESIGN_VIEWPORT,
  );
});

test('preset start comes from factory and user presets, with the default otherwise', () => {
  const spiral = FACTORY_PRESETS.find((preset) => preset.start.formation === 'spiral');
  assert.deepEqual(presetStartForValue(`factory:${spiral.id}`, []), spiral.start);

  const userStart = { formation: 'name', ballX: 10, ballY: 90, ballSpeed: 400, particleSpeed: 0 };
  const users = [
    { name: 'With start', start: userStart, settings: FACTORY_PRESETS[0].settings },
    { name: 'Old', settings: FACTORY_PRESETS[0].settings },
  ];
  assert.deepEqual(presetStartForValue('user:0', users), userStart);
  assert.deepEqual(presetStartForValue('user:1', users), DEFAULT_PRESET_START);
  assert.equal(presetStartForValue('user:2', users), null);
  assert.equal(presetStartForValue('custom', users), null);
});

test('preset edit outcome returns to Applied, shows Modified, or falls back to Custom', () => {
  const applied = presetFromSettings(DEFAULT_SETTINGS, null);
  const changed = presetFromSettings({ ...DEFAULT_SETTINGS, particleCount: 999 }, null);
  const pinned = presetFromSettings(DEFAULT_SETTINGS, 'audio');

  assert.equal(presetSettingsEqual(applied, presetFromSettings(DEFAULT_SETTINGS, null)), true);
  assert.equal(presetSettingsEqual(applied, changed), false);
  assert.equal(presetSettingsEqual(applied, pinned), false);

  // Editing back to the applied values restores Applied.
  assert.equal(presetEditOutcome(applied, applied, 'factory:x'), 'applied');
  // Any setting or pin difference keeps the preset selected as Modified.
  assert.equal(presetEditOutcome(changed, applied, 'factory:x'), 'modified');
  assert.equal(presetEditOutcome(pinned, applied, 'user:3'), 'modified');
  // Without an applied snapshot, or after the selection became Custom, edits are Custom.
  assert.equal(presetEditOutcome(changed, null, 'factory:x'), 'custom');
  assert.equal(presetEditOutcome(changed, applied, 'custom'), 'custom');
});

test('a change in a preset\'s My Panel rows or their order is Modified', () => {
  const withRows = (items) => presetFromSettings(DEFAULT_SETTINGS, null, items);
  const applied = withRows(['mode.flash', 'audio.sound']);

  assert.equal(presetEditOutcome(withRows(['mode.flash', 'audio.sound']), applied, 'user:0'), 'applied');
  assert.equal(presetEditOutcome(withRows(['audio.sound', 'mode.flash']), applied, 'user:0'), 'modified');
  assert.equal(presetEditOutcome(withRows(['mode.flash']), applied, 'user:0'), 'modified');
  // A preset without rows stays Applied, because the browser's list is not part of it.
  const noRows = presetFromSettings(DEFAULT_SETTINGS, null);
  assert.equal(presetEditOutcome(presetFromSettings(DEFAULT_SETTINGS, null), noRows, 'factory:x'), 'applied');
});

test('runtime-only settings do not turn an applied preset into Modified', () => {
  const applied = presetFromSettings(DEFAULT_SETTINGS, null);
  const runtimeOnly = presetFromSettings(
    { ...DEFAULT_SETTINGS, debug: !DEFAULT_SETTINGS.debug, soundEnabled: !DEFAULT_SETTINGS.soundEnabled },
    null,
  );

  assert.equal(presetEditOutcome(runtimeOnly, applied, 'factory:x'), 'applied');
});

// Structure audit F2 (2026-11-28): the Modified comparison goes field by
// field, so the order a preset object was built in does not matter.
test('preset equality ignores key order but keeps missing and empty My Panel apart', async () => {
  const { presetSettingsEqual } = await import('../.test-build/app/presetValues.js');
  const preset = presetFromSettings(DEFAULT_SETTINGS, 'audio');
  const reversed = Object.fromEntries(Object.entries(preset).reverse());
  assert.notEqual(JSON.stringify(reversed), JSON.stringify(preset));
  assert.equal(presetSettingsEqual(reversed, preset), true);
  assert.equal(presetSettingsEqual({ ...preset, particleCount: preset.particleCount + 1 }, preset), false);
  assert.equal(presetSettingsEqual({ ...preset, pinnedGroup: null }, preset), false);
  const withRows = presetFromSettings(DEFAULT_SETTINGS, null, ['ball.size']);
  const emptyRows = presetFromSettings(DEFAULT_SETTINGS, null, []);
  const noRows = presetFromSettings(DEFAULT_SETTINGS, null);
  assert.equal(presetSettingsEqual(emptyRows, noRows), false);
  assert.equal(presetSettingsEqual(withRows, emptyRows), false);
  assert.equal(presetSettingsEqual(withRows, presetFromSettings(DEFAULT_SETTINGS, null, ['ball.size'])), true);
  const snapped = presetFromSettings(DEFAULT_SETTINGS, null, undefined, [DEFAULT_SETTINGS]);
  assert.equal(presetSettingsEqual(snapped, noRows), false);
  assert.equal(presetSettingsEqual(snapped, presetFromSettings(DEFAULT_SETTINGS, null, undefined, [DEFAULT_SETTINGS])), true);
});
