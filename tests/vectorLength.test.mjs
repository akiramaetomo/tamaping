import assert from 'node:assert/strict';
import test from 'node:test';

import { vectorLength } from '../.test-build/sim/vectorLength.js';

test('vectorLength matches Math.hypot over the crawlers\' range', () => {
  for (const [x, y] of [[0, 0], [3, 4], [-3, 4], [1e-6, 2e-6], [420, -685], [0.37, 12.9]]) {
    const expected = Math.hypot(x, y);
    assert.ok(Math.abs(vectorLength(x, y) - expected) <= 1e-12 * Math.max(1, expected), `${x},${y}`);
  }
});
