// The shapes of the soft creatures' skins. Spec: `Proposed: step 2, a smooth
// parasite skin and a snake skin`.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  crawlerDrawingFromParams, larvaLayout, larvaReferenceTone, larvaTone, outlineStride, LARVA_BODY, parasiteWidth, setCrawlerDrawing, slenderWidth, snakeWidth,
  OUTLINE_STEP_PX, SNAKE_HEAD, SNAKE_TAIL, SLENDER_WIDTH,
} from '../.test-build/render/larvaPaint.js';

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

test('the outline skips samples only where they lie closer than the step, at most 4 to a corner', () => {
  // Samples 0.92 px apart (a slender body on the phone): every second;
  // 0.74 px apart: every third.
  assert.equal(outlineStride(110, 120), 2);
  assert.equal(outlineStride(88, 120), 3);
  // A large body keeps every sample; a tiny one at most 4 to a corner.
  assert.equal(outlineStride(OUTLINE_STEP_PX * 120, 120), 1);
  assert.equal(outlineStride(1000, 120), 1);
  assert.equal(outlineStride(10, 120), 4);
  assert.equal(outlineStride(0, 120), 1);
  // `?crawldraw=legacy` keeps every sample.
  setCrawlerDrawing('legacy');
  try {
    assert.equal(outlineStride(10, 120), 1);
  } finally {
    setCrawlerDrawing('gl');
  }
  assert.equal(crawlerDrawingFromParams(new URLSearchParams('crawldraw=legacy')), 'legacy');
  // `gl` is the default (2026-12-26); `shared` stays as a switch.
  assert.equal(crawlerDrawingFromParams(new URLSearchParams('crawldraw=x')), 'gl');
  assert.equal(crawlerDrawingFromParams(new URLSearchParams('')), 'gl');
  assert.equal(crawlerDrawingFromParams(new URLSearchParams('crawldraw=shared')), 'shared');
  // `?crawldraw=gl`: the canvas keeps the `shared` paths for the bodies it
  // still draws.
  assert.equal(crawlerDrawingFromParams(new URLSearchParams('crawldraw=GL')), 'gl');
  setCrawlerDrawing('gl');
  try {
    assert.equal(outlineStride(10, 120), 4);
  } finally {
    setCrawlerDrawing('gl');
  }
});

test('a laid-out straight body lies on its spine with the larva widths', () => {
  for (const form of ['round', 'slender', 'thread']) {
    const body = LARVA_BODY[form];
    const joints = new Float64Array(body.joints * 2);
    for (let j = 0; j < body.joints; j += 1) joints[j * 2] = j * body.spacing * 10;
    const { n, centre, normals, widths } = larvaLayout(joints, 0, 10, form, 'larva', 0, false);
    assert.equal(centre.length, (n + 1) * 2);
    for (let k = 0; k <= n; k += 1) {
      assert.ok(Math.abs(centre[k * 2 + 1]) < 1e-9, `${form} ${k} on the spine`);
      if (k > 0) assert.ok(centre[k * 2] > centre[(k - 1) * 2], `${form} ${k} from nose to tail`);
      // Normals point up (-y) on a body whose nose lies at the left.
      assert.ok(Math.abs(normals[k * 2 + 1] + 1) < 1e-9);
      // The round form's nose closes to a point.
      assert.ok(widths[k] > 0 || (form === 'round' && k === 0), `  width`);
    }
    // At rest the samples lie evenly along the spine.
    const step = (centre[n * 2] - centre[0]) / n;
    assert.ok(Math.abs(centre[2] - centre[0] - step) < 1e-6 * step * n, form);
  }
});

// The GPU mesh tints its picture, painted at the reference tone, by each
// body's tone over it, in 8 bits: no tone may be brighter than the
// reference, and the brightest come close to it (else the picture would
// waste its range).
test('every skin\'s tones lie at or below its reference tone, the brightest close to it', () => {
  let seed = 1;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const cases = [['larva', 'plain'], ['parasite', 'plain'], ['caterpillar', 'plain'],
    ['snake', 'plain'], ['snake', 'stripes'], ['snake', 'blotches']];
  for (const [skin, pattern] of cases) {
    const reference = larvaReferenceTone(skin, pattern);
    const top = [0, 0, 0];
    for (let i = 0; i < 5000; i += 1) {
      const tone = larvaTone(skin, pattern, random);
      for (let c = 0; c < 3; c += 1) {
        assert.ok(tone[c] <= reference[c], `${skin}:${pattern} channel ${c}: ${tone[c]} > ${reference[c]}`);
        top[c] = Math.max(top[c], tone[c]);
      }
    }
    for (let c = 0; c < 3; c += 1) assert.ok(top[c] >= reference[c] - 3, `${skin}:${pattern} channel ${c} reaches ${top[c]} of ${reference[c]}`);
  }
});

// The GPU strip (`render/crawlerStrip.ts`): on a hairpin at the bend limit,
// the shadow's columns (the widest strip) never cross their neighbours.
// The body's strip is not held back: it lies over itself as the canvas
// outline does.
// The translucent parasite's body strip is held back too, its columns
// reaching almost to the crossing (`BODY_FOLD_MARGIN`): they never pass it.
test('a strip bent through a hairpin never folds over itself', async () => {
  const { BODY_FOLD_MARGIN, FOLD_MARGIN, foldReach, smoothNormals } = await import('../.test-build/render/crawlerStrip.js');
  const radius = 10;
  const strips = [
    // The shadow's margin (1.5 x TOP_SHADOW_BLUR radii), on every skin.
    { skin: 'larva', margin: FOLD_MARGIN, pad: 1.05 * radius, slack: 0 },
    { skin: 'snake', margin: FOLD_MARGIN, pad: 1.05 * radius, slack: 0 },
    // The parasite's body (`BODY_PAD` 0.15 radii).
    { skin: 'parasite', margin: BODY_FOLD_MARGIN, pad: 0.15 * radius, slack: 0 },
  ];
  for (const { skin, margin, pad, slack } of strips)
  for (const form of ['round', 'slender', 'long', 'thin', 'thread']) {
    const body = LARVA_BODY[form];
    for (const squirm of [0, 1]) {
      for (const turn of [1, -1]) {
        const joints = new Float64Array(body.joints * 2);
        const turnJoints = Math.ceil(Math.PI / body.maxBend);
        const straight = Math.max(1, Math.floor((body.joints - turnJoints) / 2));
        let x = 0;
        let y = 0;
        let heading = 0;
        for (let j = 0; j < body.joints; j += 1) {
          joints[j * 2] = x;
          joints[j * 2 + 1] = y;
          if (j >= straight && j < straight + turnJoints) heading += (turn * Math.PI) / turnJoints;
          x += Math.cos(heading) * body.spacing * radius;
          y += Math.sin(heading) * body.spacing * radius;
        }
        const { n, centre, widths } = larvaLayout(joints, 0, radius, form, skin, squirm, false);
        const perJoint = n / (body.joints - 1);
        const normals = smoothNormals(centre, n, Math.max(2, Math.round(perJoint / 2)), []);
        const reach = foldReach(centre, normals, n, [], margin);
        {
          for (const side of [1, -1]) {
            const end = (k) => {
              const d = Math.min(widths[k] + pad, reach[k * 2 + (side > 0 ? 0 : 1)]);
              return [centre[k * 2] + side * normals[k * 2] * d, centre[k * 2 + 1] + side * normals[k * 2 + 1] * d];
            };
            for (let k = 0; k < n; k += 1) {
              const [ax, ay] = end(k);
              const [bx, by] = end(k + 1);
              const cx = centre[(k + 1) * 2] - centre[k * 2];
              const cy = centre[(k + 1) * 2 + 1] - centre[k * 2 + 1];
              const length = cx * cx + cy * cy;
              assert.ok((bx - ax) * cx + (by - ay) * cy > -slack * length, `${skin} ${form} squirm=${squirm} turn=${turn} side=${side} k=${k}`);
            }
          }
        }
      }
    }
  }
});
