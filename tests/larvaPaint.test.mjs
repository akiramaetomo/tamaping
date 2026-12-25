// The shapes of the soft creatures' skins. Spec: `Proposed: step 2, a smooth
// parasite skin and a snake skin`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parasiteWidth, slenderWidth, snakeWidth, SNAKE_HEAD, SNAKE_TAIL, SLENDER_WIDTH } from '../.test-build/render/larvaPaint.js';

const along = (f, from, to, n = 200) => Array.from({ length: n + 1 }, (_, k) => f(from + ((to - from) * k) / n));

test('the parasite is even, with both ends tapering and never closing', () => {
  for (const u of [0.15, 0.5, 0.85]) assert.ok(Math.abs(parasiteWidth(u) - SLENDER_WIDTH) < 1e-9, `u ${u}`);
  assert.ok(parasiteWidth(0) < 0.4 * SLENDER_WIDTH && parasiteWidth(0) > 0.3 * SLENDER_WIDTH);
  assert.ok(parasiteWidth(1) < 0.35 * SLENDER_WIDTH && parasiteWidth(1) > 0.25 * SLENDER_WIDTH);
  // Narrowing toward each end, never widening.
  const front = along(parasiteWidth, 0, 0.1);
  const back = along(parasiteWidth, 0.9, 1);
  assert.ok(front.every((w, k) => k === 0 || w >= front[k - 1] - 1e-12));
  assert.ok(back.every((w, k) => k === 0 || w <= back[k - 1] + 1e-12));
});

test('the snake has a head wider than its neck, an even trunk and a tail tapering to a point', () => {
  const head = Math.max(...along(snakeWidth, 0, SNAKE_HEAD));
  const neck = Math.min(...along(snakeWidth, SNAKE_HEAD * 0.6, SNAKE_HEAD + 0.06));
  assert.ok(head > 1.25 * SLENDER_WIDTH && head <= 1.3 * SLENDER_WIDTH + 1e-9, `head ${head}`);
  assert.ok(neck < 0.9 * SLENDER_WIDTH, `neck ${neck}`);
  assert.ok(head / neck > 1.4);
  for (const u of [0.2, 0.5, 1 - SNAKE_TAIL]) assert.ok(Math.abs(snakeWidth(u) - SLENDER_WIDTH) < 1e-9, `u ${u}`);
  assert.ok(snakeWidth(1) < 0.05 * SLENDER_WIDTH);
  const tail = along(snakeWidth, 1 - SNAKE_TAIL, 1);
  assert.ok(tail.every((w, k) => k === 0 || w < tail[k - 1] + 1e-12));
  // Half way down the tail it is still about half as wide: a taper, not a stub.
  const mid = snakeWidth(1 - SNAKE_TAIL / 2) / SLENDER_WIDTH;
  assert.ok(mid > 0.4 && mid < 0.6, `mid ${mid}`);
});

test('the larva keeps its width: the slender profile is unchanged by the new skins', () => {
  assert.ok(Math.abs(slenderWidth(0.5) - SLENDER_WIDTH) < 1e-9);
});

// `Thread` (twice `Thin`'s length) draws its ends at half the share
// (`ENDS`), so they are as long in radii as on `Thin`.
test('on Thread the ends keep Thin\'s length: half the share of a body twice as long', () => {
  for (const u of [0, 0.01, 0.02, 0.03]) {
    assert.ok(Math.abs(parasiteWidth(u / 2, 0.5) - parasiteWidth(u)) < 1e-9, `parasite head ${u}`);
    assert.ok(Math.abs(parasiteWidth(1 - u / 2, 0.5) - parasiteWidth(1 - u)) < 1e-9, `parasite tail ${u}`);
    assert.ok(Math.abs(snakeWidth(u / 2, 0.5) - snakeWidth(u)) < 1e-9, `snake head ${u}`);
  }
  for (const u of [0.02, 0.08, 0.14]) assert.ok(Math.abs(snakeWidth(1 - u / 2, 0.5) - snakeWidth(1 - u)) < 1e-9, `snake tail ${u}`);
  assert.ok(Math.abs(snakeWidth(0.5, 0.5) - SLENDER_WIDTH) < 1e-9);
});
