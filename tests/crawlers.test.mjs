// The soft creatures in the app: `Crawl`, `Resistance` and `Shape`
// `Crawler` on dots another engine moves. Spec: `Proposed: the soft
// creatures in the app`.
import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier2d-compat';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { CRAWLER_BODIES, CRAWL_SWAY_ANGLES, Crawlers, bodyWaveActs, crawlerParams, crawlersAct, setCrawlerCapProbe, swayChoice, swayChoicePatch } from '../.test-build/sim/crawlers.js';
import { CRAWL_EASE, PULSE_DEPTH, SOFT_MAX_COUNT, SWAY_ANGLE, SoftCrowd, SLENDER_BODY, THIN_BODY } from '../.test-build/sim/softCrowd.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';
import { presetFromSettings, normalizePresetSettings } from '../.test-build/sim/presets.js';

await RAPIER.init();

const DT = 1 / 60;

function seeded(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// A stand-in for the app's physics: moves each dot by its velocity, damps
// it, and bounces it off the walls (the speed mirrored, the dot put back).
function engine(dots, width, height, radius, damping = 0) {
  const bodies = dots.map(([x, y, vx, vy]) => {
    const body = {
      p: { x, y },
      v: { x: vx, y: vy },
      translation: () => ({ ...body.p }),
      linvel: () => ({ ...body.v }),
      setLinvel: (v) => { body.v = { x: v.x, y: v.y }; },
    };
    return body;
  });
  const step = (dt) => {
    for (const body of bodies) {
      body.v.x /= 1 + dt * damping;
      body.v.y /= 1 + dt * damping;
      body.p.x += body.v.x * dt;
      body.p.y += body.v.y * dt;
      if (body.p.x < radius || body.p.x > width - radius) {
        const low = body.p.x < radius;
        body.p.x = low ? radius : width - radius;
        if (low === body.v.x < 0) body.v.x = -body.v.x;
      }
      if (body.p.y < radius || body.p.y > height - radius) {
        const low = body.p.y < radius;
        body.p.y = low ? radius : height - radius;
        if (low === body.v.y < 0) body.v.y = -body.v.y;
      }
    }
  };
  return { bodies, step };
}

function scene(settings, world, width, height, radius) {
  return {
    settings,
    bodies: world.bodies,
    ids: world.bodies.map((_, i) => i),
    radiusOf: () => radius,
    width,
    height,
  };
}

function run(crawlers, settings, world, size, radius, seconds, weave = () => {}) {
  for (let t = 0; t < seconds; t += DT) {
    crawlers.before(DT, scene(settings, world, size, size, radius), weave);
    world.step(DT);
    crawlers.after(DT, scene(settings, world, size, size, radius));
  }
}

const speed = (body) => Math.hypot(body.v.x, body.v.y);

// `Crawlers` draws its wander and turns from `Math.random`; seeded here so
// every run is the same (unseeded, three tests failed now and then).
const realRandom = Math.random;
const seed = Number(process.env.CRAWL_SEED ?? 1);
beforeEach(() => {
  Math.random = seeded(seed);
});
afterEach(() => {
  Math.random = realRandom;
});

test('every existing work is untouched: with the defaults nothing acts and no velocity changes', () => {
  assert.equal(crawlersAct(DEFAULT_SETTINGS, 30), false);
  const world = engine([[100, 100, 37, -5]], 400, 400, 10);
  const crawlers = new Crawlers();
  run(crawlers, DEFAULT_SETTINGS, world, 400, 10, 0.5);
  assert.equal(world.bodies[0].v.x, 37);
  assert.equal(crawlers.snapshot(DEFAULT_SETTINGS), null);
});

test('the external steps lay the same bodies as the trial page\'s own step', () => {
  const params = { resistance: 3, reach: 'body', crawl: 20, turns: true, width: 3000, height: 3000 };
  const a = new SoftCrowd(20, 12, 20, 3000, 3000, seeded(5), SLENDER_BODY);
  const b = new SoftCrowd(20, 12, 20, 3000, 3000, seeded(5), SLENDER_BODY);
  for (let n = 0; n < 300; n += 1) {
    a.step(DT, params);
    b.drive(DT, params);
    b.meetOthers(DT, params);
    for (let i = 0; i < b.count; i += 1) {
      b.x[i] += b.vx[i] * DT;
      b.y[i] += b.vy[i] * DT;
    }
    b.trace(DT, params);
  }
  assert.deepEqual(Array.from(b.joints), Array.from(a.joints));
  assert.deepEqual(Array.from(b.rank), Array.from(a.rank));
});

test('Crawl brings a dot to its own speed and a knock fades back in about CRAWL_EASE, at both ends of the range', () => {
  for (const crawl of [5, 200]) {
    for (const radius of [2, 100]) {
      const settings = { ...DEFAULT_SETTINGS, particleCrawl: crawl, particleCrawlTurns: false, particleCrawlWander: 'low' };
      const world = engine([[1500, 1500, 0, 0]], 3000, 3000, radius);
      const crawlers = new Crawlers();
      run(crawlers, settings, world, 3000, radius, 2);
      assert.ok(Math.abs(speed(world.bodies[0]) - crawl) < crawl * 0.02, `crawl ${crawl} r ${radius}: ${speed(world.bodies[0])}`);
      // The Ball knocks it sideways at 300 px/s.
      const { x, y } = world.bodies[0].v;
      world.bodies[0].v = { x: x - (y / crawl) * 300, y: y + (x / crawl) * 300 };
      run(crawlers, settings, world, 3000, radius, CRAWL_EASE);
      const left = speed(world.bodies[0]);
      // After one CRAWL_EASE about 1/e of the knock is left.
      assert.ok(left < crawl + 300 / Math.E * 1.15 && left > crawl * 0.9, `crawl ${crawl} r ${radius}: ${left}`);
    }
  }
});

// The drive brings back a share of the difference each step, Damping takes
// a share of the speed: they settle at Crawl / (1 + Damping * CRAWL_EASE).
// The default Damping (0.01) leaves 99.5%.
test('Damping still brakes a crawling dot, to Crawl / (1 + Damping x CRAWL_EASE); Weight has no say', () => {
  const settings = { ...DEFAULT_SETTINGS, particleCrawl: 40, particleCrawlTurns: false, particleCrawlWander: 'low' };
  const world = engine([[1500, 1500, 40, 0]], 3000, 3000, 10, 1);
  run(new Crawlers(), settings, world, 3000, 10, 3);
  const s = speed(world.bodies[0]);
  assert.ok(Math.abs(s - 40 / (1 + CRAWL_EASE)) < 40 * 0.03, `${s}`);
  const heavy = engine([[1500, 1500, 40, 0]], 3000, 3000, 10, 1);
  run(new Crawlers(), { ...settings, particleMass: 100 }, heavy, 3000, 10, 3);
  assert.ok(Math.abs(speed(heavy.bodies[0]) - s) < 2);
});

test('at a wall the heading turns with the bounce: the dot does not press into it', () => {
  for (const turns of [false, true]) {
    const settings = { ...DEFAULT_SETTINGS, particleCrawl: 60, particleCrawlTurns: turns, particleCrawlWander: 'low' };
    const world = engine([[30, 200, -60, 0]], 400, 400, 10);
    const crawlers = new Crawlers();
    let atWall = 0;
    let farthest = 0;
    for (let t = 0; t < 4; t += DT) {
      crawlers.before(DT, scene(settings, world, 400, 400, 10), () => {});
      world.step(DT);
      crawlers.after(DT, scene(settings, world, 400, 400, 10));
      if (world.bodies[0].p.x <= 10.001) atWall += 1;
      farthest = Math.max(farthest, world.bodies[0].p.x);
    }
    // A few steps against the wall at most, then it crawls away (with
    // Sharp turns a later hook may bring it back, so not where it ends).
    assert.ok(atWall <= 3, `turns ${turns}: ${atWall} steps at the wall`);
    assert.ok(farthest > 60, `turns ${turns}: farthest x ${farthest}`);
  }
});

test('Resistance acts in Independent overlap only, and Whole body is the head for other shapes', () => {
  const base = { ...DEFAULT_SETTINGS, particleResistance: 'body' };
  const overlap = { ...base, collisionMode: 'independence-overlapping' };
  const physical = { ...base, collisionMode: 'collision-physical' };
  assert.equal(crawlerParams(overlap, 1, 1).resistance > 0, true);
  assert.equal(crawlerParams(physical, 1, 1).resistance, 0);
  assert.equal(crawlerParams(overlap, 1, 1).reach, 'head');
  assert.equal(crawlerParams({ ...overlap, particleShape: 'crawler' }, 1, 1).reach, 'body');
  assert.equal(crawlersAct(physical, 30), false);
  // Two overlapping circles meeting head on slow each other in overlap.
  const world = engine([[195, 200, 30, 0], [205, 200, -30, 0]], 400, 400, 10);
  run(new Crawlers(), overlap, world, 400, 10, 0.2);
  assert.ok(speed(world.bodies[0]) < 25, `${speed(world.bodies[0])}`);
});

test('Weave\'s turn becomes the crawler\'s own heading, so Crawl does not undo it', () => {
  const settings = { ...DEFAULT_SETTINGS, particleCrawl: 30, particleCrawlTurns: false, particleCrawlWander: 'low', particleWeave: true };
  // The heading after 1 s, then one step of Weave that turns the dot by
  // `angle`, then 2 s. Run twice with the same random numbers, so the
  // wander's drift is the same in both and only the turn differs.
  const heading = (angle) => {
    Math.random = seeded(seed + 100);
    const world = engine([[1500, 1500, 30, 0]], 3000, 3000, 10);
    const crawlers = new Crawlers();
    run(crawlers, settings, world, 3000, 10, 1);
    let once = true;
    const turn = () => {
      if (!once) return;
      once = false;
      const { x, y } = world.bodies[0].v;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      world.bodies[0].v = { x: x * c - y * s, y: x * s + y * c };
    };
    run(crawlers, settings, world, 3000, 10, 2, turn);
    return Math.atan2(world.bodies[0].v.y, world.bodies[0].v.x);
  };
  const plain = heading(0);
  const turnedHeading = heading(Math.PI / 6);
  const turned = Math.atan2(Math.sin(turnedHeading - plain), Math.cos(turnedHeading - plain));
  // The drive keeps the turn: still 30 degrees after 2 s.
  assert.ok(Math.abs(turned - Math.PI / 6) < 0.05, `${turned}`);
});

test('Crawler: the snapshot has each build\'s joints; nothing acts past SOFT_MAX_COUNT', () => {
  for (const build of ['stout', 'slender', 'long', 'thin', 'thread']) {
    const settings = { ...DEFAULT_SETTINGS, particleShape: 'crawler', particleCrawlerBuild: build, particleCrawl: 20 };
    const world = engine([[100, 100, 20, 0], [300, 300, 0, 20]], 400, 400, 8);
    const crawlers = new Crawlers();
    run(crawlers, settings, world, 400, 8, 1);
    const snap = crawlers.snapshot(settings);
    assert.equal(snap.count, 2);
    assert.equal(snap.jointsPerBody, CRAWLER_BODIES[build].joints);
    assert.equal(snap.joints.length, 2 * CRAWLER_BODIES[build].joints * 2);
    assert.equal(snap.order.length, 2);
    // Joints a spacing apart: the body keeps its length.
    const spacing = CRAWLER_BODIES[build].spacing * 8;
    const [x0, y0, x1, y1] = snap.joints;
    assert.ok(Math.abs(Math.hypot(x1 - x0, y1 - y0) - spacing) < 1e-6);
    assert.equal(crawlers.snapshot({ ...settings, particleShape: 'fish' }), null);
  }
  const crowded = { ...DEFAULT_SETTINGS, particleShape: 'crawler', particleCrawl: 20 };
  assert.equal(crawlersAct(crowded, SOFT_MAX_COUNT), true);
  assert.equal(crawlersAct(crowded, SOFT_MAX_COUNT + 1), false);
  // `Thread` acts up to the same count as every build (user, 2026-12-27).
  const thread = { ...crowded, particleCrawlerBuild: 'thread' };
  assert.equal(crawlersAct(thread, SOFT_MAX_COUNT), true);
  assert.equal(crawlersAct(thread, SOFT_MAX_COUNT + 1), false);
  // A measuring page with `?benchcount=` lifts the cap to its count only.
  setCrawlerCapProbe(800);
  assert.equal(crawlersAct(thread, 800), true);
  assert.equal(crawlersAct(thread, 801), false);
  setCrawlerCapProbe(0);
  assert.equal(crawlersAct(thread, SOFT_MAX_COUNT + 1), false);
});

test('Thread: Thin twice as long, the same spacing, bend limit and discs', () => {
  const thread = CRAWLER_BODIES.thread;
  assert.equal(thread.joints - 1, 2 * (THIN_BODY.joints - 1));
  assert.equal(thread.spacing, THIN_BODY.spacing);
  assert.equal(thread.maxBend, THIN_BODY.maxBend);
  assert.equal(thread.discs.length, thread.joints);
  assert.ok(thread.discs.every(([, radius]) => radius === 0.25));
});

test('a dot put far away (a resize) starts its body anew, straight behind it', () => {
  const settings = { ...DEFAULT_SETTINGS, particleShape: 'crawler', particleCrawl: 20 };
  const world = engine([[100, 100, 20, 0]], 3000, 3000, 8);
  const crawlers = new Crawlers();
  run(crawlers, settings, world, 3000, 8, 0.5);
  world.bodies[0].p = { x: 2000, y: 2000 };
  run(crawlers, settings, world, 3000, 8, DT);
  const snap = crawlers.snapshot(settings);
  const n = snap.jointsPerBody;
  const tailX = snap.joints[(n - 1) * 2];
  const tailY = snap.joints[(n - 1) * 2 + 1];
  assert.ok(Math.hypot(tailX - 2000, tailY - 2000) < (n - 1) * SLENDER_BODY.spacing * 8 + 1);
});

test('the new settings are saved with a work, and an old work loads them off', () => {
  const custom = {
    ...DEFAULT_SETTINGS,
    particleShape: 'crawler',
    particleCrawlerBuild: 'thin',
    particleCrawlerSkin: 'caterpillar',
    particleCrawlerPattern: 'stripes',
    particleCrawlerSquirm: false,
    particleCrawl: 150,
    particleCrawlWander: 'low',
    particleCrawlTurns: false,
    particleCrawlSway: 'deep',
    particleCrawlPulse: true,
    particleCrawlerWave: 'twoDeep',
    particleResistance: 'body',
  };
  const loaded = normalizePresetSettings(presetFromSettings(custom));
  for (const key of Object.keys(custom).filter((k) => k.startsWith('particleCrawl') || k === 'particleResistance' || k === 'particleShape')) {
    assert.deepEqual(loaded[key], custom[key], key);
  }
  const old = presetFromSettings(DEFAULT_SETTINGS);
  for (const key of ['particleCrawlerBuild', 'particleCrawl', 'particleResistance', 'particleCrawlSway', 'particleCrawlPulse', 'particleCrawlerWave']) delete old[key];
  const before = normalizePresetSettings(old);
  assert.deepEqual(
    [before.particleCrawl, before.particleResistance, before.particleCrawlSway, before.particleCrawlPulse, before.particleCrawlerWave],
    [0, 'off', 'off', false, 'off'],
  );
  assert.equal(normalizePresetSettings({ ...old, particleCrawl: 900, particleShape: 'worm' }).particleCrawl, 200);
  assert.equal(normalizePresetSettings({ ...old, particleShape: 'worm' }).particleShape, 'circle');
});

// `Skin` `Plain` (spec `Proposed: Plain for the Crawler's Skin`).
test('Skin Plain is saved with a work; a work without the key stays Larva', () => {
  const plain = normalizePresetSettings(presetFromSettings({ ...DEFAULT_SETTINGS, particleShape: 'crawler', particleCrawlerSkin: 'plain' }));
  assert.equal(plain.particleCrawlerSkin, 'plain');
  const old = presetFromSettings({ ...DEFAULT_SETTINGS, particleShape: 'crawler' });
  delete old.particleCrawlerSkin;
  assert.equal(normalizePresetSettings(old).particleCrawlerSkin, 'larva');
  assert.equal(DEFAULT_SETTINGS.particleCrawlerSkin, 'larva');
});

// Step 2: the snake's rows (spec `Step 2 proposed: the snake's rows`).

test('Body (the wave) turns Sway off; on Stout and on a circle Body goes straight', () => {
  const base = { ...DEFAULT_SETTINGS, particleShape: 'crawler', particleCrawl: 150, particleCrawlSway: 'snake', particleCrawlerBuild: 'thin' };
  assert.equal(crawlerParams(base, 500, 500).sway, SWAY_ANGLE);
  assert.equal(crawlerParams(base, 500, 500).undulate, 0);
  const waved = { ...base, particleCrawlerWave: 'one' };
  assert.equal(bodyWaveActs(waved), true);
  assert.equal(crawlerParams(waved, 500, 500).sway, 0);
  assert.ok(crawlerParams(waved, 500, 500).undulate > 0);
  // `Body` where the wave cannot act: no wave, and no swing either.
  const stout = { ...waved, particleCrawlerBuild: 'stout' };
  assert.equal(bodyWaveActs(stout), false);
  assert.equal(crawlerParams(stout, 500, 500).sway, 0);
  assert.equal(crawlerParams(stout, 500, 500).undulate, 0);
  const circle = { ...waved, particleShape: 'circle' };
  assert.equal(bodyWaveActs(circle), false);
  assert.equal(crawlerParams(circle, 500, 500).sway, 0);
  // `Crawl` 0: the still wave stays (user, 2026-12-21).
  assert.ok(crawlerParams({ ...waved, particleCrawl: 0 }, 500, 500).undulate > 0);
  assert.deepEqual(Object.values(CRAWL_SWAY_ANGLES), [0, SWAY_ANGLE / 2, SWAY_ANGLE, 1.6]);
  for (const wave of ['two', 'twoDeep']) {
    const params = crawlerParams({ ...waved, particleCrawlerWave: wave }, 500, 500);
    assert.ok(params.undulate > 0 && params.bodyWave > 0, wave);
  }
  assert.equal(crawlerParams({ ...base, particleCrawlPulse: true }, 500, 500).pulse, PULSE_DEPTH);
  assert.equal(crawlerParams(base, 500, 500).pulse, 0);
});

test('one Sway row: the value read from the two keys, and what each value writes', () => {
  const base = { ...DEFAULT_SETTINGS };
  assert.equal(swayChoice(base), 'off');
  assert.equal(swayChoice({ ...base, particleCrawlSway: 'deep' }), 'deep');
  assert.equal(swayChoice({ ...base, particleCrawlerWave: 'two' }), 'body');
  // Saved with both (possible from 2026-12-20): reads as what it showed.
  assert.equal(swayChoice({ ...base, particleCrawlSway: 'snake', particleCrawlerWave: 'one' }), 'body');
  assert.deepEqual(swayChoicePatch('gentle', 'two'), { particleCrawlSway: 'gentle', particleCrawlerWave: 'off' });
  assert.deepEqual(swayChoicePatch('off', 'two'), { particleCrawlSway: 'off', particleCrawlerWave: 'off' });
  assert.deepEqual(swayChoicePatch('body', 'twoDeep'), { particleCrawlSway: 'off', particleCrawlerWave: 'twoDeep' });
  for (const choice of ['off', 'gentle', 'snake', 'deep', 'body']) {
    assert.equal(swayChoice({ ...base, ...swayChoicePatch(choice, 'one') }), choice);
  }
});

test('Sway swings a circle sideways off its course, more the deeper it is', () => {
  const sideways = (sway) => {
    const settings = { ...DEFAULT_SETTINGS, particleCrawl: 60, particleCrawlTurns: false, particleCrawlWander: 'low', particleCrawlSway: sway };
    const world = engine([[1500, 1500, 60, 0]], 3000, 3000, 10);
    const crawlers = new Crawlers();
    let most = 0;
    for (let t = 0; t < 3; t += DT) {
      run(crawlers, settings, world, 3000, 10, DT);
      most = Math.max(most, Math.abs(world.bodies[0].v.y) / 60);
    }
    return most;
  };
  const [off, gentle, snake, deep] = ['off', 'gentle', 'snake', 'deep'].map(sideways);
  assert.ok(gentle > off + 0.3 && snake > gentle && deep > snake, `${off} ${gentle} ${snake} ${deep}`);
});

test('Pulse keeps the mean speed at Crawl and nearly stops the head once a wave', () => {
  for (const crawl of [5, 200]) {
    const settings = { ...DEFAULT_SETTINGS, particleCrawl: crawl, particleCrawlTurns: false, particleCrawlWander: 'low', particleCrawlPulse: true };
    const world = engine([[1500, 1500, 0, 0]], 3000, 3000, 10);
    const crawlers = new Crawlers();
    run(crawlers, settings, world, 3000, 10, 3);
    // The path's length (the heading wanders, so not the distance gone).
    let path = 0;
    let slowest = Infinity;
    const seconds = 6;
    for (let t = 0; t < seconds; t += DT) {
      const from = { ...world.bodies[0].p };
      run(crawlers, settings, world, 3000, 10, DT);
      path += Math.hypot(world.bodies[0].p.x - from.x, world.bodies[0].p.y - from.y);
      slowest = Math.min(slowest, speed(world.bodies[0]));
    }
    const mean = path / seconds;
    assert.ok(Math.abs(mean - crawl) < crawl * 0.12, `crawl ${crawl}: mean ${mean}`);
    assert.ok(slowest < crawl * 0.35, `crawl ${crawl}: slowest ${slowest}`);
  }
});

test('both ends: every build, each Sway and Body wave, Crawl 0, 5 and 200, Size 2 and 100 stay finite and in the field', () => {
  const size = 1200;
  for (const build of Object.keys(CRAWLER_BODIES)) {
    for (const [sway, wave] of [['deep', 'off'], ['gentle', 'off'], ['off', 'one'], ['snake', 'two'], ['off', 'twoDeep']]) {
      for (const crawl of [0, 5, 200]) {
        for (const radius of [2, 100]) {
          const settings = {
            ...DEFAULT_SETTINGS,
            particleShape: 'crawler',
            particleCrawlerBuild: build,
            particleCrawl: crawl,
            particleCrawlSway: sway,
            particleCrawlerWave: wave,
            particleCrawlPulse: true,
            particleResistance: 'body',
            collisionMode: 'independence-overlapping',
          };
          const dots = Array.from({ length: 6 }, (_, i) => [200 + i * 150, 600, 0, 0]);
          const world = engine(dots, size, size, radius);
          const crawlers = new Crawlers();
          run(crawlers, settings, world, size, radius, 1.5);
          const snap = crawlers.snapshot(settings);
          const tag = `${build} ${sway}/${wave} crawl ${crawl} r ${radius}`;
          for (const value of snap.joints) assert.ok(Number.isFinite(value), tag);
          for (const body of world.bodies) {
            assert.ok(body.p.x >= radius - 1e-6 && body.p.x <= size - radius + 1e-6, tag);
          }
        }
      }
    }
  }
});

// Audit finding G12 (2026-12-22): the crowd before kept its headings, and
// `Crawl` pulled the new start back to them within half a second.
test('Restart, Reset and a preset switch: each crawler heads where its start sends it, its body behind it', () => {
  const start = { formation: 'spiral', ballX: 50, ballY: 50, ballSpeed: 0, particleSpeed: 100 };
  const again = {
    restart: () => {},
    reset: (world) => world.reset(),
    preset: (world, settings) => world.updateSettings(settings, true),
  };
  for (const particleCrawl of [5, 200]) {
    for (const particleShape of ['circle', 'crawler']) {
      const settings = {
        ...DEFAULT_SETTINGS, particleShape, particleCrawl, particleCount: 30, particleRadius: 10,
        particleLinearDamping: 0, controlBallMode: 'touch', gravityMode: 'none', collisionMode: 'independence-overlapping',
      };
      for (const [name, prepare] of Object.entries(again)) {
        const world = new DotpingPhysicsWorld(RAPIER, 900, 900, settings);
        world.applyStart(start);
        for (let i = 0; i < 300; i += 1) world.step(DT);
        prepare(world, settings);
        world.applyStart(start);
        const before = world.snapshot();
        if (particleShape === 'crawler') {
          const { count, joints, jointsPerBody, ids } = before.crawlers;
          assert.equal(count, 30);
          for (let i = 0; i < count; i += 1) {
            const at = i * jointsPerBody * 2;
            const dot = before.particles[ids[i]];
            assert.ok(Math.hypot(joints[at] - dot.x, joints[at + 1] - dot.y) < 1e-3, `${name}: the head is at the dot`);
            // The spiral's first dot stands still: it has no way to face.
            if (dot.speed < 1) continue;
            const facing = Math.atan2(joints[at + 1] - joints[at + 3], joints[at] - joints[at + 2]);
            assert.ok(Math.cos(facing - Math.atan2(dot.vy, dot.vx)) > 0.999, `${name}: the body lies behind`);
          }
        }
        // A quarter second: too short for `Wander`, long enough for an old
        // heading to show (at `Crawl` 200 it would turn most dots).
        for (let i = 0; i < 15; i += 1) world.step(DT);
        const now = world.snapshot().particles;
        const turned = before.particles
          .map((dot, i) => dot.speed < 1 ? 0 : Math.acos(Math.min((dot.vx * now[i].vx + dot.vy * now[i].vy) / (dot.speed * now[i].speed), 1)))
          .sort((a, b) => a - b);
        assert.ok(turned[15] < 0.2, `${name}, ${particleShape}, Crawl ${particleCrawl}: median turn ${turned[15]}`);
      }
    }
  }
});
