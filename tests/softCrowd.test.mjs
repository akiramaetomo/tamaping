// Soft creatures that crawl over each other. Spec: `Proposed: soft creatures
// that crawl over each other`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DOT_BODY, SLENDER_BODY as SLENDER, SoftCrowd, STOUT_BODY as STOUT, THIN_BODY as THIN, THREAD_BODY } from '../.test-build/sim/softCrowd.js';

const DT = 1 / 60;
const FIELD = { width: 2000, height: 2000 };

function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Two bodies heading straight at each other, heads `gap` px apart.
function headOn({ radius = 12, speed = 20, gap = 30 } = {}) {
  const crowd = new SoftCrowd(2, radius, 0, FIELD.width, FIELD.height, seeded(1));
  crowd.place(0, 1000 - gap / 2, 1000, 0);
  crowd.place(1, 1000 + gap / 2, 1000, Math.PI);
  crowd.vx[0] = speed;
  crowd.vx[1] = -speed;
  return crowd;
}

const speedOf = (crowd, i) => Math.hypot(crowd.vx[i], crowd.vy[i]);

test('resistance keeps the pair\'s momentum and never throws the bodies back', () => {
  for (const resistance of [3, 1000]) {
    const crowd = headOn({ gap: 4 });
    crowd.radius[1] = 20;
    crowd.vy[0] = 7;
    const before = [0, 1].map((i) => [crowd.vx[i], crowd.vy[i]]);
    const mass = (i) => crowd.radius[i] ** 2;
    crowd.step(0.1, { resistance, reach: 'head', crawl: 0, ...FIELD });
    for (const axis of [0, 1]) {
      const p0 = mass(0) * before[0][axis] + mass(1) * before[1][axis];
      const p1 = mass(0) * [crowd.vx[0], crowd.vy[0]][axis] + mass(1) * [crowd.vx[1], crowd.vy[1]][axis];
      assert.ok(Math.abs(p0 - p1) < 1e-6 * Math.abs(p0 || 1), `momentum ${p0} -> ${p1}`);
    }
    // The relative velocity only shrinks; it never turns round.
    assert.ok(crowd.vx[1] - crowd.vx[0] <= 1e-9, 'the pair still closes or stands');
    assert.ok(crowd.vx[1] - crowd.vx[0] >= before[1][0] - before[0][0]);
  }
});

test('the smaller body gives way more', () => {
  const crowd = headOn({ gap: 4 });
  crowd.radius[1] = 6;
  crowd.step(DT, { resistance: 3, reach: 'head', crawl: 0, ...FIELD });
  assert.ok(Math.abs(crowd.vx[1] + 20) > Math.abs(crowd.vx[0] - 20) * 3);
});

test('without a drive two that meet head on stay stuck; with one they press, slow and part', () => {
  const stuck = headOn();
  for (let s = 0; s < 60 * 20; s += 1) stuck.step(DT, { resistance: 3, reach: 'head', crawl: 0, ...FIELD });
  assert.equal(stuck.touching.size, 1);
  assert.ok(speedOf(stuck, 0) < 0.5);

  const crawling = headOn();
  let lowest = Infinity;
  let parted = -1;
  for (let s = 0; s < 60 * 20 && parted < 0; s += 1) {
    crawling.step(DT, { resistance: 3, reach: 'head', crawl: 20, ...FIELD });
    lowest = Math.min(lowest, speedOf(crawling, 0));
    if (s > 60 && crawling.touching.size === 0) parted = s * DT;
  }
  assert.ok(lowest < 0.5 * 20, `lowest speed ${lowest}`);
  assert.ok(parted > 0 && parted < 15, `parted after ${parted} s`);
});

test('with resistance off, nothing slows the bodies', () => {
  const crowd = headOn();
  for (let s = 0; s < 120; s += 1) crowd.step(DT, { resistance: 3, reach: 'off', crawl: 0, ...FIELD });
  assert.equal(speedOf(crowd, 0), 20);
  assert.equal(speedOf(crowd, 1), 20);
});

test('resistance along the whole body reaches where the heads do not', () => {
  // Body 1 lies across behind body 0's head: only body 0's tail is touched.
  const make = () => {
    const crowd = new SoftCrowd(2, 12, 0, FIELD.width, FIELD.height, seeded(2));
    crowd.place(0, 1000, 1000, 0);
    crowd.place(1, 1000 - 30, 1018, -Math.PI / 2);
    crowd.vy[1] = -20;
    return crowd;
  };
  const head = make();
  const body = make();
  head.step(DT, { resistance: 3, reach: 'head', crawl: 0, ...FIELD });
  body.step(DT, { resistance: 3, reach: 'body', crawl: 0, ...FIELD });
  assert.equal(head.touching.size, 1, 'they touch either way');
  assert.equal(speedOf(head, 1), 20);
  assert.ok(speedOf(body, 1) < 20);
});

test('the one climbing ends on top, and the order holds while they touch', () => {
  const crowd = new SoftCrowd(2, 12, 0, FIELD.width, FIELD.height, seeded(3));
  // Body 0 crawls into the side of body 1, which lies still.
  crowd.place(0, 1000, 1000 + 40, -Math.PI / 2);
  crowd.place(1, 1010, 1000, 0);
  crowd.rank[0] = 0;
  crowd.rank[1] = 1;
  let seen = null;
  for (let s = 0; s < 60 * 10; s += 1) {
    crowd.step(DT, { resistance: 3, reach: 'head', crawl: 20, ...FIELD });
    crowd.vx[1] = 0;
    crowd.vy[1] = 0;
    if (crowd.touching.size === 1) {
      const order = Array.from(crowd.drawOrder()).join();
      seen ??= order;
      assert.equal(order, seen, 'no change of places while touching');
      assert.equal(crowd.onTop[0], 1);
    }
  }
  assert.equal(seen, '1,0');
});

test('one common order: no ring forms in a crowd, and touching bodies never swap', () => {
  const crowd = new SoftCrowd(100, 12, 20, 390, 760, seeded(4));
  let previous = new Map();
  for (let s = 0; s < 60 * 30; s += 1) {
    crowd.step(DT, { resistance: 3, reach: 'head', crawl: 20, width: 390, height: 760 });
    const now = new Map();
    for (const key of crowd.touching) {
      const i = Math.floor(key / 100);
      const j = key % 100;
      const above = crowd.rank[i] > crowd.rank[j] ? i : j;
      now.set(key, above);
      if (previous.has(key)) assert.equal(previous.get(key), above);
    }
    previous = now;
  }
  // A common order cannot hold a ring; the ranks are all different.
  assert.equal(new Set(crowd.rank).size, 100);
});

test('the same seed gives the same crowd', () => {
  const run = () => {
    const crowd = new SoftCrowd(30, 12, 20, 390, 760, seeded(5));
    for (let s = 0; s < 600; s += 1) crowd.step(DT, { resistance: 3, reach: 'body', crawl: 20, width: 390, height: 760 });
    return Array.from(crowd.x).join();
  };
  assert.equal(run(), run());
});

test('bodies stay inside the walls and keep crawling at the ends of the range', () => {
  for (const [resistance, crawl, radius] of [[0, 100, 2], [10, 100, 100], [10, 1, 12], [0.1, 20, 12]]) {
    const crowd = new SoftCrowd(30, radius, crawl, 390, 760, seeded(6));
    for (let s = 0; s < 60 * 20; s += 1) crowd.step(DT, { resistance, reach: 'body', crawl, width: 390, height: 760 });
    for (let i = 0; i < 30; i += 1) {
      assert.ok(Number.isFinite(crowd.x[i]) && Number.isFinite(crowd.vx[i]));
      assert.ok(crowd.x[i] >= radius - 1e-9 && crowd.x[i] <= 390 - radius + 1e-9);
      assert.ok(crowd.y[i] >= radius - 1e-9 && crowd.y[i] <= 760 - radius + 1e-9);
    }
  }
});

test('no joint bends tighter than the body is wide, even in a pressed crowd', async () => {
  const { JOINTS, MAX_BEND } = await import('../.test-build/sim/softCrowd.js');
  const crowd = new SoftCrowd(100, 12, 20, 390, 760, seeded(7));
  let worst = 0;
  for (let s = 0; s < 60 * 20; s += 1) {
    crowd.step(DT, { resistance: 10, reach: 'body', crawl: 20, width: 390, height: 760 });
    for (let i = 0; i < 100; i += 1) {
      for (let k = 2; k < JOINTS; k += 1) {
        const at = (n) => [crowd.joints[(i * JOINTS + n) * 2], crowd.joints[(i * JOINTS + n) * 2 + 1]];
        const [ax, ay] = at(k - 2);
        const [bx, by] = at(k - 1);
        const [cx, cy] = at(k);
        const bend = Math.abs(Math.atan2((bx - ax) * (cy - by) - (by - ay) * (cx - bx), (bx - ax) * (cx - bx) + (by - ay) * (cy - by)));
        worst = Math.max(worst, bend);
      }
    }
  }
  assert.ok(worst <= MAX_BEND + 1e-6, `worst bend ${worst}`);
});

// The slender build and hard turns (2026-12-19).
const bendsOf = (crowd, i) => {
  const m = crowd.body.joints;
  const at = (n) => [crowd.joints[(i * m + n) * 2], crowd.joints[(i * m + n) * 2 + 1]];
  const bends = [];
  for (let k = 2; k < m; k += 1) {
    const [ax, ay] = at(k - 2);
    const [bx, by] = at(k - 1);
    const [cx, cy] = at(k);
    bends.push(Math.atan2((bx - ax) * (cy - by) - (by - ay) * (cx - bx), (bx - ax) * (cx - bx) + (by - ay) * (cy - by)));
  }
  return bends;
};
const crossesItself = (crowd, i) => {
  const m = crowd.body.joints;
  const width = 0.9 * crowd.radius[i];
  for (let a = 0; a < m; a += 1) {
    for (let b = a + 4; b < m; b += 1) {
      const dx = crowd.joints[(i * m + a) * 2] - crowd.joints[(i * m + b) * 2];
      const dy = crowd.joints[(i * m + a) * 2 + 1] - crowd.joints[(i * m + b) * 2 + 1];
      if (dx * dx + dy * dy < width * width) return true;
    }
  }
  return false;
};

test('the slender build is about 7 times as long as it is wide and keeps its bend limit', async () => {
  const { SLENDER_BODY } = await import('../.test-build/sim/softCrowd.js');
  const width = 2 * Math.max(...SLENDER_BODY.discs.map(([, r]) => r));
  const length = (SLENDER_BODY.joints - 1) * SLENDER_BODY.spacing + width;
  assert.ok(length / width >= 6 && length / width <= 8, `ratio ${length / width}`);
  // A bend tighter than the half-width would fold the drawn body.
  assert.ok(SLENDER_BODY.spacing / SLENDER_BODY.maxBend > width / 2);
  for (const [resistance, crawl, turns] of [[10, 20, true], [0.1, 100, true], [10, 1, false]]) {
    const crowd = new SoftCrowd(100, 12, crawl, 390, 760, seeded(8), SLENDER_BODY);
    let worst = 0;
    for (let s = 0; s < 60 * 15; s += 1) {
      crowd.step(DT, { resistance, reach: 'body', crawl, turns, width: 390, height: 760 });
      if (s % 10) continue;
      for (let i = 0; i < 100; i += 1) worst = Math.max(worst, ...bendsOf(crowd, i).map(Math.abs));
    }
    assert.ok(worst <= SLENDER_BODY.maxBend + 1e-6, `worst bend ${worst}`);
  }
});

test('hard turns curl the slender body into a hook, but not into a coil', async () => {
  const { SLENDER_BODY } = await import('../.test-build/sim/softCrowd.js');
  const crowd = new SoftCrowd(30, 12, 20, FIELD.width, FIELD.height, seeded(9), SLENDER_BODY);
  let hooked = 0;
  let crossed = 0;
  let looks = 0;
  for (let s = 0; s < 60 * 60; s += 1) {
    crowd.step(DT, { resistance: 3, reach: 'head', crawl: 20, turns: true, ...FIELD });
    if (s % 30) continue;
    for (let i = 0; i < 30; i += 1) {
      looks += 1;
      // The head end turned back at least 120 degrees against the tail end.
      if (Math.abs(bendsOf(crowd, i).reduce((a, b) => a + b, 0)) > (2 * Math.PI) / 3) hooked += 1;
      if (crossesItself(crowd, i)) crossed += 1;
    }
  }
  assert.ok(hooked / looks > 0.03, `hooked ${hooked / looks}`);
  assert.ok(crossed / looks < 0.01, `crossed ${crossed / looks}`);
  // Without turns, no hooks that tight.
  const calm = new SoftCrowd(30, 12, 20, FIELD.width, FIELD.height, seeded(9), SLENDER_BODY);
  let calmHooked = 0;
  for (let s = 0; s < 60 * 60; s += 1) {
    calm.step(DT, { resistance: 3, reach: 'head', crawl: 20, ...FIELD });
    if (s % 30) continue;
    for (let i = 0; i < 30; i += 1) if (Math.abs(bendsOf(calm, i).reduce((a, b) => a + b, 0)) > (2 * Math.PI) / 3) calmHooked += 1;
  }
  assert.ok(calmHooked < hooked / 5, `calm ${calmHooked} vs ${hooked}`);
});

test('with turns on, bodies at a wall turn away and stay inside', async () => {
  const { SLENDER_BODY } = await import('../.test-build/sim/softCrowd.js');
  for (const crawl of [1, 20, 100]) {
    const crowd = new SoftCrowd(30, 12, crawl, 390, 760, seeded(10), SLENDER_BODY);
    for (let s = 0; s < 60 * 20; s += 1) crowd.step(DT, { resistance: 3, reach: 'head', crawl, turns: true, width: 390, height: 760 });
    for (let i = 0; i < 30; i += 1) {
      assert.ok(Number.isFinite(crowd.heading[i]));
      assert.ok(crowd.x[i] >= 12 - 1e-9 && crowd.x[i] <= 390 - 12 + 1e-9);
      assert.ok(crowd.y[i] >= 12 - 1e-9 && crowd.y[i] <= 760 - 12 + 1e-9);
    }
  }
  // A body crawling straight into a wall comes away from it.
  const one = new SoftCrowd(1, 12, 20, 400, 400, seeded(11), SLENDER_BODY);
  one.place(0, 300, 200, 0.2);
  for (let s = 0; s < 60 * 15; s += 1) one.step(DT, { resistance: 0, reach: 'off', crawl: 20, turns: true, width: 400, height: 400 });
  assert.ok(one.x[0] < 388 - 12, `x ${one.x[0]}`);
});

// `Sway` and the pulsed crawl (2026-12-20). Spec: `Proposed: Sway and a
// pulsed crawl for the soft creatures`.
const lone = (crawl, body) => {
  const crowd = new SoftCrowd(1, 12, crawl, 1e5, 1e5, seeded(12), body);
  crowd.place(0, 5e4, 5e4, 0);
  // Already moving along its heading, so no start-up difference fades.
  crowd.vx[0] = crawl;
  crowd.vy[0] = 0;
  return crowd;
};
const free = (crawl, more = {}) => ({ resistance: 0, reach: 'off', crawl, width: 1e5, height: 1e5, ...more });

test('the squirm runs one wave per stride: 1.4 s at Crawl 20, faster when faster, still at 0', async () => {
  const { SQUIRM_STRIDE } = await import('../.test-build/sim/softCrowd.js');
  assert.ok(Math.abs((SQUIRM_STRIDE * 12) / 20 - 1.4) < 1e-12);
  for (const crawl of [20, 100]) {
    const crowd = lone(crawl);
    const start = crowd.squirm[0];
    let turned = 0;
    let last = start;
    for (let s = 0; s < 60; s += 1) {
      crowd.step(DT, free(crawl));
      turned += (crowd.squirm[0] - last + 2 * Math.PI) % (2 * Math.PI);
      last = crowd.squirm[0];
    }
    const expected = (2 * Math.PI * crawl) / (SQUIRM_STRIDE * 12);
    assert.ok(Math.abs(turned - expected) < 1e-9, `crawl ${crawl}: ${turned} rad in 1 s`);
  }
  const still = lone(0);
  const before = still.squirm[0];
  for (let s = 0; s < 60; s += 1) still.step(DT, free(0));
  assert.equal(still.squirm[0], before);
});

test('the pulsed crawl keeps Crawl as the mean speed and nearly stops once a wave', async () => {
  const { PULSE_DEPTH, SLENDER_BODY, STOUT_BODY } = await import('../.test-build/sim/softCrowd.js');
  for (const body of [STOUT_BODY, SLENDER_BODY]) {
    for (const crawl of [1, 20, 100]) {
      const crowd = lone(crawl, body);
      for (let s = 0; s < 120; s += 1) crowd.step(DT, free(crawl, { pulse: PULSE_DEPTH }));
      let dist = 0;
      let lowest = Infinity;
      let highest = 0;
      // Whole waves: 1.4 s at Crawl 20, scaled by speed.
      const steps = Math.round((10 * 1.4 * 20 * 60) / crawl);
      for (let s = 0; s < steps; s += 1) {
        const x = crowd.x[0];
        const y = crowd.y[0];
        crowd.step(DT, free(crawl, { pulse: PULSE_DEPTH }));
        dist += Math.hypot(crowd.x[0] - x, crowd.y[0] - y);
        const v = Math.hypot(crowd.vx[0], crowd.vy[0]);
        lowest = Math.min(lowest, v);
        highest = Math.max(highest, v);
      }
      const mean = dist / (steps * DT);
      assert.ok(Math.abs(mean / crawl - 1) < 0.03, `crawl ${crawl}: mean ${mean}`);
      assert.ok(lowest < 0.2 * crawl && highest > 1.7 * crawl, `crawl ${crawl}: ${lowest} to ${highest}`);
    }
  }
});

test('sway swings the course by distance crawled: the same S at every speed, and none when stopped', async () => {
  const { SLENDER_BODY, SWAY_ANGLE, swayWave } = await import('../.test-build/sim/softCrowd.js');
  const length = (SLENDER_BODY.joints - 1) * SLENDER_BODY.spacing * 12;
  const wavelength = swayWave(SLENDER_BODY) * 12;
  for (const crawl of [20, 100]) {
    const crowd = lone(crawl, SLENDER_BODY);
    let crossings = 0;
    let widest = 0;
    let side = 0;
    let dist = 0;
    for (let s = 0; s < (60 * 4000) / crawl; s += 1) {
      crowd.step(DT, free(crawl, { sway: SWAY_ANGLE }));
      dist += crawl * DT;
      // The course against the heading: the swing itself.
      const off = Math.atan2(Math.sin(Math.atan2(crowd.vy[0], crowd.vx[0]) - crowd.heading[0]), Math.cos(Math.atan2(crowd.vy[0], crowd.vx[0]) - crowd.heading[0]));
      if (dist > length) widest = Math.max(widest, Math.abs(off));
      if (Math.sign(off) !== side && Math.abs(off) > 0.1) {
        crossings += side !== 0 ? 1 : 0;
        side = Math.sign(off);
      }
    }
    // Two crossings a wavelength.
    const waves = crossings / 2;
    const expected = 4000 / wavelength;
    assert.ok(Math.abs(waves / expected - 1) < 0.05, `crawl ${crawl}: ${waves} waves, expected ${expected}`);
    assert.ok(Math.abs(widest - SWAY_ANGLE) < 0.02, `crawl ${crawl}: widest ${widest}`);
  }
});

test('the snake\'s S is wide enough to see: over a radius sideways on both builds', async () => {
  const { SLENDER_BODY, STOUT_BODY, SWAY_ANGLE, swayWave } = await import('../.test-build/sim/softCrowd.js');
  for (const body of [STOUT_BODY, SLENDER_BODY]) {
    // A heading that swings by A sin(2 pi s / L) reaches A L / 2 pi sideways.
    assert.ok((SWAY_ANGLE * swayWave(body)) / (2 * Math.PI) > 1, `${body.joints} joints`);
    // Measured: the head's path against its mean line, no wander between.
    const crowd = lone(20, body);
    let low = Infinity;
    let high = -Infinity;
    for (let s = 0; s < 60 * 20; s += 1) {
      crowd.step(DT, free(20, { sway: SWAY_ANGLE }));
      // Sideways from the heading's line through the start.
      const side = -Math.sin(crowd.heading[0]) * (crowd.x[0] - 5e4) + Math.cos(crowd.heading[0]) * (crowd.y[0] - 5e4);
      if (s > 60 * 5 && s < 60 * 8) {
        low = Math.min(low, side);
        high = Math.max(high, side);
      }
    }
    assert.ok((high - low) / 2 > 0.8 * 12, `${body.joints} joints: ${(high - low) / 2} px`);
  }
});

test('sway stays within what each build can bend, slow and fast', async () => {
  const { LONG_BODY, SLENDER_BODY, STOUT_BODY, SWAY_ANGLE, SWAY_DEEP, WANDER_CALM } = await import('../.test-build/sim/softCrowd.js');
  // The deep sway with full wander, slow: the wander's turns add to the S's
  // bends, and 4% of the long build's joints reach the limit (a joint then
  // bends less than the path; not seen). Held at that.
  const cases = [
    [SWAY_ANGLE / 2, 1, 0.02],
    [SWAY_ANGLE, 1, 0.02],
    [SWAY_DEEP, WANDER_CALM, 0.02],
    [SWAY_DEEP, 1, 0.05],
  ];
  for (const body of [STOUT_BODY, SLENDER_BODY, LONG_BODY]) {
    for (const [sway, wander, limit] of cases) {
      for (const crawl of [20, 150]) {
        const crowd = lone(crawl, body);
        let clipped = 0;
        let looks = 0;
        for (let s = 0; s < 60 * 30; s += 1) {
          crowd.step(DT, free(crawl, { sway, wander }));
          if (s < 300 || s % 10) continue;
          for (const bend of bendsOf(crowd, 0)) {
            looks += 1;
            if (Math.abs(bend) > body.maxBend - 1e-6) clipped += 1;
          }
        }
        assert.ok(clipped / looks < limit, `maxBend ${body.maxBend}, sway ${sway}, wander ${wander}, crawl ${crawl}: clipped ${clipped / looks}`);
      }
    }
  }
});

test('the deep sway lengthens the wave with the swing; up to the snake\'s swing the wave stays', async () => {
  const { LONG_BODY, SLENDER_BODY, SWAY_ANGLE, SWAY_DEEP, swayWave } = await import('../.test-build/sim/softCrowd.js');
  for (const body of [SLENDER_BODY, LONG_BODY]) {
    assert.equal(swayWave(body, SWAY_ANGLE / 2), swayWave(body));
    assert.equal(swayWave(body, SWAY_ANGLE), swayWave(body));
    assert.ok(Math.abs(swayWave(body, SWAY_DEEP) / swayWave(body) - SWAY_DEEP / SWAY_ANGLE) < 1e-12);
  }
  // The spec's numbers: 11.5 radii on the long build, about 1.1 waves along it.
  assert.ok(Math.abs(swayWave(LONG_BODY, SWAY_DEEP) - 11.5) < 0.05);
  const along = ((LONG_BODY.joints - 1) * LONG_BODY.spacing) / swayWave(LONG_BODY, SWAY_DEEP);
  assert.ok(Math.abs(along - 1.11) < 0.01, `${along} waves`);
});

test('a fast body draws the same S as a slow one: the body follows the step in pieces', async () => {
  const { LONG_BODY, SWAY_DEEP } = await import('../.test-build/sim/softCrowd.js');
  // No wander: it turns per second, so a slow body would get more of it per
  // length crawled. Only the rope's geometry is compared.
  // Sideways reach of the joints from the head-tail chord, averaged (px).
  const width = (crowd) => {
    const n = crowd.body.joints;
    const j = crowd.joints;
    const [hx, hy, tx, ty] = [j[0], j[1], j[(n - 1) * 2], j[(n - 1) * 2 + 1]];
    const chord = Math.hypot(hx - tx, hy - ty) || 1;
    let low = 0;
    let high = 0;
    for (let k = 0; k < n; k += 1) {
      const side = ((j[k * 2] - tx) * (hy - ty) - (j[k * 2 + 1] - ty) * (hx - tx)) / chord;
      low = Math.min(low, side);
      high = Math.max(high, side);
    }
    return (high - low) / 2;
  };
  const mean = (crawl) => {
    const crowd = lone(crawl, LONG_BODY);
    let sum = 0;
    let looks = 0;
    // The same distance at both speeds: 40 waves' worth of steps at 20 px/s.
    const steps = Math.round((60 * 4000) / crawl);
    for (let s = 0; s < steps; s += 1) {
      crowd.step(DT, free(crawl, { sway: SWAY_DEEP, wander: 0 }));
      if (s > steps / 10 && s % Math.max(1, Math.round(steps / 3000)) === 0) {
        sum += width(crowd);
        looks += 1;
      }
    }
    return sum / looks;
  };
  const slow = mean(20);
  const fast = mean(150);
  // In one piece the fast S was 10% narrower; in pieces, under 1%.
  assert.ok(Math.abs(fast / slow - 1) < 0.02, `slow ${slow} px, fast ${fast} px`);
});

test('a pushed body comes back to its own motion with CRAWL_EASE, the pulse and the sway shown in full', async () => {
  const { CRAWL_EASE, PULSE_DEPTH, SWAY_ANGLE } = await import('../.test-build/sim/softCrowd.js');
  const crowd = lone(20);
  const params = free(20, { pulse: PULSE_DEPTH, sway: SWAY_ANGLE });
  for (let s = 0; s < 120; s += 1) crowd.step(DT, params);
  // The own motion of the last step, read back from a body never pushed.
  const twin = lone(20);
  for (let s = 0; s < 120; s += 1) twin.step(DT, params);
  crowd.vy[0] += 30;
  for (let s = 0; s < Math.round(CRAWL_EASE * 60); s += 1) {
    crowd.step(DT, params);
    twin.step(DT, params);
  }
  const left = crowd.vy[0] - twin.vy[0];
  assert.ok(Math.abs(left / 30 - Math.exp(-1)) < 0.02, `left ${left / 30}`);
});

test('the same seed gives the same crowd with sway and the pulse on', async () => {
  const { PULSE_DEPTH, SWAY_ANGLE } = await import('../.test-build/sim/softCrowd.js');
  const run = () => {
    const crowd = new SoftCrowd(30, 12, 20, 390, 760, seeded(13));
    for (let s = 0; s < 600; s += 1) crowd.step(DT, { resistance: 3, reach: 'body', crawl: 20, turns: true, sway: SWAY_ANGLE, pulse: PULSE_DEPTH, width: 390, height: 760 });
    return Array.from(crowd.x).join();
  };
  assert.equal(run(), run());
});

// The long build and a calm wander (2026-12-20). Spec: `Proposed: from
// larvae to snakes and parasites, step by step`, step 1.
test('the long build is about 13 times as long as it is wide and keeps its bend limit with the snake sway', async () => {
  const { LONG_BODY, SWAY_ANGLE } = await import('../.test-build/sim/softCrowd.js');
  const width = 2 * Math.max(...LONG_BODY.discs.map(([, r]) => r));
  const length = (LONG_BODY.joints - 1) * LONG_BODY.spacing + width;
  assert.ok(length / width >= 12 && length / width <= 15, `ratio ${length / width}`);
  for (const [crawl, turns] of [[20, false], [100, true], [1, false]]) {
    const crowd = new SoftCrowd(30, 12, crawl, 390, 760, seeded(14), LONG_BODY);
    let worst = 0;
    for (let s = 0; s < 60 * 10; s += 1) {
      crowd.step(DT, { resistance: 3, reach: 'body', crawl, turns, sway: SWAY_ANGLE, width: 390, height: 760 });
      if (s % 10) continue;
      for (let i = 0; i < 30; i += 1) worst = Math.max(worst, ...bendsOf(crowd, i).map(Math.abs));
    }
    assert.ok(worst <= LONG_BODY.maxBend + 1e-6, `worst bend ${worst}`);
  }
});

test('a calm wander turns the heading less, by its share', async () => {
  const { WANDER_CALM } = await import('../.test-build/sim/softCrowd.js');
  const spread = (wander) => {
    let sum = 0;
    for (let seed = 20; seed < 40; seed += 1) {
      const crowd = new SoftCrowd(1, 12, 20, 1e5, 1e5, seeded(seed));
      crowd.place(0, 5e4, 5e4, 0);
      for (let s = 0; s < 60 * 10; s += 1) crowd.step(DT, free(20, { wander }));
      sum += crowd.heading[0] ** 2;
    }
    return Math.sqrt(sum / 20);
  };
  const ratio = spread(WANDER_CALM) / spread(1);
  assert.ok(Math.abs(ratio - WANDER_CALM) < 0.05, `ratio ${ratio}`);
});

// `蛇行` `胴から` (spec `Step 1c, a swing that grows along the body`): the
// body's wave on a straight path (no wander), slow and fast.
const bodyWave = async (crawl, undulate, body) => {
  const crowd = lone(crawl, body);
  const n = body.joints;
  const low = new Array(n).fill(Infinity);
  const high = new Array(n).fill(-Infinity);
  let facing = 0;
  let clipped = 0;
  let looks = 0;
  let gaps = 0;
  const steps = Math.round((60 * 6000) / crawl);
  for (let s = 0; s < steps; s += 1) {
    crowd.step(DT, free(crawl, { undulate, wander: 0 }));
    if (s < steps * 0.3) continue;
    const j = crowd.joints;
    for (let k = 0; k < n; k += 1) {
      low[k] = Math.min(low[k], j[k * 2 + 1]);
      high[k] = Math.max(high[k], j[k * 2 + 1]);
      if (k > 0) gaps = Math.max(gaps, Math.abs(Math.hypot(j[k * 2] - j[k * 2 - 2], j[k * 2 + 1] - j[k * 2 - 1]) - body.spacing * 12));
    }
    facing = Math.max(facing, Math.abs(Math.atan2(j[1] - j[3], j[0] - j[2])));
    for (const bend of bendsOf(crowd, 0)) {
      looks += 1;
      if (Math.abs(bend) > body.maxBend - 1e-6) clipped += 1;
    }
  }
  const reach = (u) => (high[Math.round(u * (n - 1))] - low[Math.round(u * (n - 1))]) / 2 / 12;
  return { head: reach(0), mid: reach(0.5), tail: reach(1), facing, clipped: clipped / looks, gaps };
};

test('the body\'s wave is small at the head, largest from mid body to the tail, slow and fast', async () => {
  const { BODY_SWING, LONG_BODY } = await import('../.test-build/sim/softCrowd.js');
  for (const crawl of [20, 150]) {
    const { head, mid, tail, facing } = await bodyWave(crawl, BODY_SWING, LONG_BODY);
    assert.ok(head < 0.2 * mid, `crawl ${crawl}: head ${head}, mid ${mid}`);
    assert.ok(tail > 0.8 * mid, `crawl ${crawl}: tail ${tail}, mid ${mid}`);
    assert.ok(Math.abs(mid - BODY_SWING) < 0.1 * BODY_SWING, `crawl ${crawl}: mid ${mid}`);
    // The head's facing swings far less than under the deep sway (1.56 rad).
    assert.ok(facing < 0.3, `crawl ${crawl}: facing ${facing}`);
  }
});

test('the body\'s wave keeps the body\'s length and its bend limit', async () => {
  const { BODY_SWING, LONG_BODY, SLENDER_BODY } = await import('../.test-build/sim/softCrowd.js');
  for (const [body, swing, limit] of [[LONG_BODY, BODY_SWING, 0.02], [LONG_BODY, 1, 0.02], [SLENDER_BODY, BODY_SWING, 0.07]]) {
    for (const crawl of [20, 150]) {
      const { clipped, gaps } = await bodyWave(crawl, swing, body);
      assert.ok(gaps < 1e-9, `${body.joints} joints, crawl ${crawl}: spacing off by ${gaps} px`);
      assert.ok(clipped < limit, `${body.joints} joints, swing ${swing}, crawl ${crawl}: clipped ${clipped}`);
    }
  }
});

// Largest frame-to-frame jump of any joint (px): `p(t+1) - 2 p(t) + p(t-1)`.
const jumps = (crowd, steps, params, from = 0) => {
  let a = null;
  let b = null;
  let most = 0;
  for (let s = 0; s < steps; s += 1) {
    crowd.step(DT, params);
    const j = Float64Array.from(crowd.joints);
    if (a && b && s >= from) {
      for (let k = 0; k < j.length; k += 2) most = Math.max(most, Math.hypot(j[k] - 2 * a[k] + b[k], j[k + 1] - 2 * a[k + 1] + b[k + 1]));
    }
    b = a;
    a = j;
  }
  return most;
};

test('after a wall the body\'s wave does not shake: no joint jumps more than its path does, roughly', async () => {
  const { BODY_SWING, LONG_BODY } = await import('../.test-build/sim/softCrowd.js');
  for (const crawl of [20, 150]) {
    for (const heading of [0, 0.09, 0.3]) {
      const make = () => {
        const crowd = new SoftCrowd(1, 12, crawl, 600, 2000, () => 0.5, LONG_BODY);
        crowd.place(0, 300, 1000, 0);
        crowd.heading[0] = heading;
        crowd.vx[0] = crawl;
        return crowd;
      };
      const steps = Math.round((60 * 1200) / crawl);
      const params = { resistance: 0, reach: 'off', crawl, wander: 0, turns: false, width: 600, height: 2000 };
      // The rope alone (no wave) as the measure of what the path itself does.
      const path = jumps(make(), steps, params, 2);
      const waved = jumps(make(), steps, { ...params, undulate: BODY_SWING }, 2);
      // Shaking from side to side was 38 to 64 px a frame.
      assert.ok(waved < 2.5 * path + 0.5, `crawl ${crawl}, heading ${heading}: ${waved} px against the path's ${path}`);
    }
  }
});

test('in a crowd at the walls the body\'s wave never throws a body across', async () => {
  const { BODY_SWING, LONG_BODY, WANDER_CALM } = await import('../.test-build/sim/softCrowd.js');
  for (const crawl of [20, 150]) {
    const crowd = new SoftCrowd(30, 12, crawl, 360, 640, seeded(7), LONG_BODY);
    const params = { resistance: 3, reach: 'head', crawl, wander: WANDER_CALM, turns: false, width: 360, height: 640, undulate: BODY_SWING };
    // Joints held at the bend limit once left the curve and ran off: 340 px.
    const most = jumps(crowd, 1200, params, 300);
    assert.ok(most < 40, `crawl ${crawl}: ${most} px`);
  }
});

test('the thin build is about 26 times as long as it is wide, moves alone exactly as the long build, and touches only where drawn', async () => {
  const { BODY_SWING, LONG_BODY, THIN_BODY, WANDER_CALM } = await import('../.test-build/sim/softCrowd.js');
  const width = 2 * Math.max(...THIN_BODY.discs.map(([, r]) => r));
  const length = (THIN_BODY.joints - 1) * THIN_BODY.spacing + width;
  assert.ok(length / width >= 24 && length / width <= 28, `ratio ${length / width}`);
  // Every joint has a disc, and neighbours overlap, so the side has no gap.
  assert.equal(THIN_BODY.discs.length, THIN_BODY.joints);
  assert.ok(2 * THIN_BODY.discs[0][1] > THIN_BODY.spacing);
  for (const crawl of [20, 150]) {
    const params = { resistance: 3, reach: 'body', crawl, turns: true, sway: 0, undulate: BODY_SWING, wander: WANDER_CALM, width: 600, height: 900 };
    const long = new SoftCrowd(1, 12, crawl, 600, 900, seeded(21), LONG_BODY);
    const thin = new SoftCrowd(1, 12, crawl, 600, 900, seeded(21), THIN_BODY);
    for (let s = 0; s < 60 * 8; s += 1) {
      long.step(DT, params);
      thin.step(DT, params);
    }
    assert.deepEqual([...thin.joints], [...long.joints]);
  }
  // Two thin bodies side by side, 0.6 radii apart: apart for the thin
  // discs (0.5 radii together), touching for the long build's.
  for (const [body, touching] of [[THIN_BODY, 0], [LONG_BODY, 1]]) {
    const crowd = new SoftCrowd(2, 12, 0, 2000, 2000, seeded(3), body);
    crowd.place(0, 1000, 1000, 0);
    crowd.place(1, 1000, 1000 + 0.6 * 12, 0);
    crowd.step(DT, { resistance: 3, reach: 'body', crawl: 0, turns: false, width: 2000, height: 2000 });
    assert.equal(crowd.touching.size, touching, `${body === THIN_BODY ? 'thin' : 'long'}`);
  }
});

test('two waves fit on the body: four turns, the tightest bends as asked, slow and fast', async () => {
  const { BODY_SWING, LONG_BODY, THIN_BODY, WAVE_BEND_DEEP, bodyWaveShape } = await import('../.test-build/sim/softCrowd.js');
  for (const body of [LONG_BODY, THIN_BODY]) {
    for (const bend of [body.spacing / body.maxBend, WAVE_BEND_DEEP]) {
      const { reach, wavelength } = bodyWaveShape(body, 2, bend);
      assert.ok(reach > 0.5 && reach < BODY_SWING, `reach ${reach}`);
      for (const crawl of [20, 150]) {
        const n = body.joints;
        const crowd = new SoftCrowd(1, 12, crawl, 4000, 4000, () => 0.5, body);
        crowd.place(0, 400, 2000, 0);
        const params = { resistance: 3, reach: 'body', crawl, turns: false, sway: 0, undulate: reach, bodyWave: wavelength, wander: 0, width: 4000, height: 4000 };
        for (let s = 0; s < 60 * 25 && crowd.x[0] < 3000; s += 1) crowd.step(DT, params);
        let turns = 0;
        let worst = 0;
        for (let s = 0; s < 120; s += 1) {
          crowd.step(DT, params);
          // Turns: peaks of the sideways offset at least a third of the reach.
          const ys = Array.from({ length: n }, (_, k) => crowd.joints[k * 2 + 1] - 2000);
          let peaks = 0;
          for (let k = 1; k < n - 1; k += 1) {
            const peak = (ys[k] - ys[k - 1]) * (ys[k + 1] - ys[k]) <= 0 && Math.abs(ys[k]) > (reach * 12) / 3;
            if (peak) peaks += 1;
          }
          turns = Math.max(turns, peaks);
          // The tightest bend, the tail's whip (last four joints) left out.
          worst = Math.max(worst, ...bendsOf(crowd, 0).slice(0, n - 6).map(Math.abs));
        }
        assert.ok(turns >= 4, `turns ${turns} (bend ${bend}, crawl ${crawl})`);
        const limit = body.spacing / bend;
        assert.ok(worst <= limit * 1.3, `worst bend ${worst} against ${limit}`);
      }
    }
  }
});

// Spec: `Proposed: 500 crawlers`, step 2b. The grid finds the same pairs in
// the same order as every pair, so the motion is the same to the bit.
test('the grid pair search moves the crowd exactly as every pair', () => {
  const cases = [
    { body: STOUT, count: 120, radius: 12, width: 390, height: 760, reach: 'body', resistance: 3 },
    { body: SLENDER, count: 200, radius: 7, width: 390, height: 760, reach: 'head', resistance: 1000 },
    { body: THIN, count: 300, radius: 5, width: 600, height: 900, reach: 'body', resistance: 0.1 },
    { body: THREAD_BODY, count: 150, radius: 5, width: 390, height: 760, reach: 'body', resistance: 3 },
    { body: DOT_BODY, count: 80, radius: 9, width: 200, height: 200, reach: 'off', resistance: 3 },
  ];
  for (const { body, count, radius, width, height, reach, resistance } of cases) {
    const make = (search) => {
      const crowd = new SoftCrowd(count, radius, 20, width, height, seeded(31), body);
      crowd.pairSearch = search;
      return crowd;
    };
    const grid = make('grid');
    const all = make('all');
    const params = { resistance, reach, crawl: 40, turns: true, sway: 0.6, pulse: 0.5, width, height };
    let touched = 0;
    for (let k = 0; k < 240; k += 1) {
      grid.step(DT, params);
      all.step(DT, params);
      touched += grid.touching.size;
      assert.deepEqual([...grid.touching].sort((a, b) => a - b), [...all.touching].sort((a, b) => a - b));
    }
    assert.ok(touched > 0, 'the case must have touches to compare');
    for (const field of ['x', 'y', 'vx', 'vy', 'heading', 'rank', 'joints', 'onTop']) {
      assert.deepEqual(grid[field], all[field], `${field} differs`);
    }
  }
});

test('the grid pair search survives a body thrown far off and a crowd of one', () => {
  const crowd = new SoftCrowd(40, 8, 20, 390, 760, seeded(32), SLENDER);
  const twin = new SoftCrowd(40, 8, 20, 390, 760, seeded(32), SLENDER);
  twin.pairSearch = 'all';
  for (const c of [crowd, twin]) c.place(3, 1e7, -1e7, 0);
  const params = { resistance: 3, reach: 'body', crawl: 0, width: 1e9, height: 1e9 };
  for (let k = 0; k < 30; k += 1) {
    crowd.step(DT, params);
    twin.step(DT, params);
  }
  assert.deepEqual(crowd.x, twin.x);
  assert.deepEqual(crowd.rank, twin.rank);
  const one = new SoftCrowd(1, 8, 20, 390, 760, seeded(33), SLENDER);
  one.step(DT, { resistance: 3, reach: 'body', crawl: 20, width: 390, height: 760 });
  assert.equal(one.touching.size, 0);
});
