// `Copy diff` on the Snap card. Spec: `Proposed: copy a change to other snaps`.
import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import {
  PRESET_TUNING_KEYS,
  emptySnapshotSlots,
  presetSnapshotFromSettings,
} from '../.test-build/sim/presets.js';
import {
  SNAP_COPY_GROUPS,
  copySnapGroups,
  snapChangedGroups,
} from '../.test-build/app/snapCopy.js';

const snap = (patch) => presetSnapshotFromSettings({ ...DEFAULT_SETTINGS, ...patch });

test('every key a slot holds is in exactly one copy group', () => {
  const seen = new Map();
  for (const group of SNAP_COPY_GROUPS) {
    for (const key of group.keys) {
      assert.ok(!seen.has(key), `${key} in ${seen.get(key)} and ${group.id}`);
      seen.set(key, group.id);
    }
  }
  assert.deepEqual([...seen.keys()].sort(), [...PRESET_TUNING_KEYS].sort());
  assert.equal(new Set(SNAP_COPY_GROUPS.map((group) => group.id)).size, SNAP_COPY_GROUPS.length);
});

test('the changes are the groups that differ from the base', () => {
  const base = snap({ audioBallVolume: -6, particleSkin: 'off' });
  assert.deepEqual(snapChangedGroups(base, base), []);
  const current = snap({ audioBallVolume: 0, particleSkin: 'marble' });
  assert.deepEqual(
    snapChangedGroups(base, current).map((group) => group.id),
    ['particles.skin', 'audio.ball.volume'],
  );
});

test('a control that writes two keys is one change', () => {
  const base = snap({ controlBallFriction: 0.1, particleFriction: 0.1 });
  const current = snap({ controlBallFriction: 0.3, particleFriction: 0.3 });
  assert.deepEqual(snapChangedGroups(base, current).map((group) => group.id), ['interaction.friction']);
});

test('copy writes only the chosen groups into the chosen filled slots', () => {
  const one = snap({ particleCount: 300, audioBallVolume: -6, particleSkin: 'off' });
  const two = snap({ particleCount: 1200, audioBallVolume: -12, particleSkin: 'off' });
  const three = snap({ particleCount: 50, audioBallVolume: -3, particleSkin: 'off' });
  const slots = emptySnapshotSlots();
  slots[0] = one;
  slots[1] = two;
  slots[2] = three;
  // On 1: a new volume and skin, and a count meant for 1 alone.
  const current = snap({ particleCount: 400, audioBallVolume: 0, particleSkin: 'marble' });
  const changed = snapChangedGroups(one, current);
  assert.deepEqual(changed.map((group) => group.id), ['particles.count', 'particles.skin', 'audio.ball.volume']);
  const chosen = changed.filter((group) => group.id !== 'particles.count');

  const next = copySnapGroups(slots, current, chosen, [0, 1, 3]);
  assert.equal(next[0].audioBallVolume, 0);
  assert.equal(next[0].particleSkin, 'marble');
  assert.equal(next[0].particleCount, 300, 'the unchecked change stays out');
  assert.equal(next[1].audioBallVolume, 0);
  assert.equal(next[1].particleSkin, 'marble');
  assert.equal(next[1].particleCount, 1200, 'the slot keeps its own values');
  assert.equal(next[2], three, 'a slot not chosen is untouched');
  assert.equal(next[3], null, 'an empty slot is never filled');
  assert.equal(slots[1].audioBallVolume, -12, 'the input is not changed');
});
