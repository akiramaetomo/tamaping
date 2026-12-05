import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_MY_PANEL_ITEMS,
  MY_PANEL_MAX_ITEMS,
  myPanelFromPresetItems,
  normalizeMyPanelState,
  parseMyPanelState,
  restoreDefaultMyPanelItems,
  toggleMyPanelItem,
} from '../.test-build/app/myPanel.js';
import {
  SETTINGS_TABS,
  resolveInitialSettingsTab,
} from '../.test-build/app/settingsTabs.js';
import { ControlRegistry } from '../.test-build/app/controlRegistry.js';

const KNOWN = new Set(['mode.flash', 'mode.name', 'ball.size', 'audio.sound']);

test('settings tab defaults to My and keeps a saved tab that still exists', () => {
  assert.equal(resolveInitialSettingsTab(null), 'my');
  assert.equal(resolveInitialSettingsTab('audio'), 'audio');
  assert.equal(resolveInitialSettingsTab('preset'), 'preset');
  assert.equal(resolveInitialSettingsTab('removed-tab'), 'my');
  // A browser that last used the removed All tab.
  assert.equal(resolveInitialSettingsTab('all'), 'my');
  assert.deepEqual(
    SETTINGS_TABS.map(([id]) => id),
    ['my', 'snap', 'preset', 'mode', 'ball', 'spin', 'particles', 'interaction', 'audio', 'utility'],
  );
});

test('My Panel state drops unknown ids, duplicates and items past the cap', () => {
  assert.deepEqual(
    normalizeMyPanelState(
      { items: ['mode.flash', 'gone', 'mode.flash', 3, 'mode.name'] },
      KNOWN,
    ),
    { items: ['mode.flash', 'mode.name'] },
  );
  // The old player pin is dropped: pinning now uses the shared pin slot.
  assert.deepEqual(
    normalizeMyPanelState({ items: [...KNOWN], pinned: true }, KNOWN, 2),
    { items: ['mode.flash', 'mode.name'] },
  );
  assert.deepEqual(parseMyPanelState('{broken', KNOWN), { items: [] });
  assert.deepEqual(parseMyPanelState('', KNOWN), { items: [] });
  assert.equal(MY_PANEL_MAX_ITEMS, 10);
});

test('a preset shows its own rows without unknown ones, or none of its own', () => {
  assert.equal(myPanelFromPresetItems(undefined, KNOWN), null);
  assert.deepEqual(myPanelFromPresetItems([], KNOWN), { items: [] });
  assert.deepEqual(
    myPanelFromPresetItems(['mode.flash', 'removed.control', 'audio.sound'], KNOWN),
    { items: ['mode.flash', 'audio.sound'] },
  );
});

test('My Panel starts with the default items only when nothing was saved', () => {
  const known = new Set([...DEFAULT_MY_PANEL_ITEMS, 'ball.size']);
  assert.deepEqual(parseMyPanelState(null, known), { items: [...DEFAULT_MY_PANEL_ITEMS] });
  // An emptied panel was saved on purpose, so it stays empty.
  assert.deepEqual(parseMyPanelState(JSON.stringify({ items: [] }), known), { items: [] });
  assert.deepEqual(restoreDefaultMyPanelItems(known), { items: [...DEFAULT_MY_PANEL_ITEMS] });
  // Unknown default ids are dropped like any other unknown id.
  assert.deepEqual(parseMyPanelState(null, KNOWN).items, ['mode.flash']);
  assert.equal(DEFAULT_MY_PANEL_ITEMS.includes('audio.sound'), false);
});

test('toggling My Panel items keeps pick order and respects the cap', () => {
  let state = { items: [] };
  state = toggleMyPanelItem(state, 'mode.name');
  state = toggleMyPanelItem(state, 'mode.flash');
  assert.deepEqual(state.items, ['mode.name', 'mode.flash']);

  const full = toggleMyPanelItem(state, 'ball.size', 2);
  assert.equal(full, state);

  state = toggleMyPanelItem(state, 'mode.name');
  assert.deepEqual(state.items, ['mode.flash']);
});

test('control registry rejects duplicate ids and syncs other live copies', () => {
  const registry = new ControlRegistry();
  const synced = [];
  let notify = () => {};
  const definition = {
    id: 'ball.size',
    card: 'ball',
    kind: 'setting',
    panelLabel: 'Ball size',
    create: (label, changed) => {
      const name = label ?? 'card';
      if (name === 'card') {
        notify = changed;
      }
      return { element: {}, sync: () => synced.push(name) };
    },
  };

  registry.define(definition);
  assert.throws(() => registry.define(definition), /Duplicate control id/);

  const copy = registry.createInstance('ball.size', 'Ball size');
  notify();
  assert.deepEqual(synced, ['Ball size']);

  registry.release(copy);
  synced.length = 0;
  registry.syncAll();
  assert.deepEqual(synced, ['card']);
  assert.deepEqual([...registry.ids()], ['ball.size']);
});

test('control registry syncId syncs only the live copies of one control', () => {
  const registry = new ControlRegistry();
  const synced = [];
  const define = (id) => registry.define({
    id,
    card: id === 'preset.select' ? 'preset' : 'ball',
    kind: 'setting',
    panelLabel: id,
    create: (label) => ({ element: {}, sync: () => synced.push(`${id}:${label ?? 'card'}`) }),
  });

  define('preset.select');
  define('ball.size');
  registry.createInstance('preset.select', 'Preset');

  registry.syncId('preset.select');
  assert.deepEqual(synced, ['preset.select:card', 'preset.select:Preset']);
});
