// The Ball's `Shape` `Crawler`: the Ball is the head of one big crawler, its
// body follows the head's path, a look only. Spec: `Proposed: Crawler for
// the Ball's Shape`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { BallCrawler, ballBodyWaveActs, ballCrawlerScale } from '../.test-build/sim/ballCrawler.js';
import { CRAWLER_BODIES } from '../.test-build/sim/crawlers.js';
import { normalizePresetSettings, presetFromSettings } from '../.test-build/sim/presets.js';

const DT = 1 / 60;
const BUILDS = ['stout', 'slender', 'long', 'thin'];
const crawler = (patch = {}) => ({ ...DEFAULT_SETTINGS, ballShape: 'crawler', ...patch });

// A Ball that moves by its velocity in a field and bounces off the walls.
function run(body, settings, ball, seconds, { width = 360, height = 800, present = () => true } = {}) {
  const head = { ...ball };
  for (let t = 0; t < Math.round(seconds / DT); t += 1) {
    head.x += head.vx * DT;
    head.y += head.vy * DT;
    if (head.x < head.radius || head.x > width - head.radius) {
      head.vx = -head.vx;
      head.x = Math.min(Math.max(head.x, head.radius), width - head.radius);
    }
    if (head.y < head.radius || head.y > height - head.radius) {
      head.vy = -head.vy;
      head.y = Math.min(Math.max(head.y, head.radius), height - head.radius);
    }
    body.after(DT, settings, head, present(t));
  }
  return head;
}

function jointsOf(snapshot) {
  const out = [];
  for (let k = 0; k < snapshot.jointsPerBody; k += 1) out.push([snapshot.joints[k * 2], snapshot.joints[k * 2 + 1]]);
  return out;
}

test('the widest part of every build is the Ball\'s disc (decision A)', () => {
  assert.equal(ballCrawlerScale(CRAWLER_BODIES.stout), 1);
  assert.equal(ballCrawlerScale(CRAWLER_BODIES.slender), 2);
  assert.equal(ballCrawlerScale(CRAWLER_BODIES.long), 2);
  assert.equal(ballCrawlerScale(CRAWLER_BODIES.thin), 4);
  for (const build of BUILDS) {
    const body = new BallCrawler();
    const ball = { x: 180, y: 400, vx: 0, vy: 0, radius: 30 };
    const snapshot = body.snapshot(crawler({ ballCrawlerBuild: build }), ball, true);
    const widest = Math.max(...CRAWLER_BODIES[build].discs.map(([, r]) => r));
    assert.ok(Math.abs(snapshot.radius[0] * widest - 30) < 1e-9, build);
  }
});

test('nothing is drawn for another shape or while the Ball is away', () => {
  const body = new BallCrawler();
  const ball = { x: 100, y: 100, vx: 0, vy: 0, radius: 20 };
  assert.equal(body.snapshot({ ...DEFAULT_SETTINGS }, ball, true), null);
  assert.equal(body.snapshot(crawler(), ball, false), null);
  assert.ok(body.snapshot(crawler(), ball, true));
});

test('the body trails behind a moving Ball, its joints a spacing apart', () => {
  for (const build of BUILDS) {
    const settings = crawler({ ballCrawlerBuild: build });
    const body = new BallCrawler();
    const head = run(body, settings, { x: 40, y: 400, vx: 120, vy: 0, radius: 10 }, 2, { width: 2000 });
    const snapshot = body.snapshot(settings, head, true);
    const joints = jointsOf(snapshot);
    const spacing = CRAWLER_BODIES[build].spacing * snapshot.radius[0];
    assert.ok(Math.abs(joints[0][0] - head.x) < 1e-9);
    for (let k = 1; k < joints.length; k += 1) {
      assert.ok(joints[k][0] < joints[k - 1][0], `${build} joint ${k} behind`);
      const gap = Math.hypot(joints[k][0] - joints[k - 1][0], joints[k][1] - joints[k - 1][1]);
      assert.ok(Math.abs(gap - spacing) < spacing * 0.02, `${build} gap ${gap} against ${spacing}`);
    }
  }
});

test('the squirm runs with the distance moved; a still or spinning Ball lies still (decision C)', () => {
  const settings = crawler();
  const body = new BallCrawler();
  const still = { x: 180, y: 400, vx: 0, vy: 0, radius: 30 };
  run(body, settings, still, 0.1);
  const before = body.snapshot(settings, still, true);
  const phase = before.squirm[0];
  const joints = Float64Array.from(before.joints);
  // The motor turns the disc in place: the head neither moves nor turns.
  run(body, settings, still, 2);
  const after = body.snapshot(settings, still, true);
  assert.equal(after.squirm[0], phase);
  assert.deepEqual(Array.from(after.joints), Array.from(joints));
  run(body, settings, { ...still, vx: 60 }, 0.5);
  assert.notEqual(body.snapshot(settings, still, true).squirm[0], phase);
});

test('the body wave lays the body off the path, not on Stout', () => {
  assert.equal(ballBodyWaveActs(crawler({ ballCrawlerWave: 'one', ballCrawlerBuild: 'stout' })), false);
  assert.equal(ballBodyWaveActs(crawler({ ballCrawlerWave: 'one', ballCrawlerBuild: 'thin' })), true);
  assert.equal(ballBodyWaveActs({ ...DEFAULT_SETTINGS, ballCrawlerWave: 'one' }), false);
  const sideways = (wave) => {
    const settings = crawler({ ballCrawlerBuild: 'thin', ballCrawlerWave: wave });
    const body = new BallCrawler();
    const head = run(body, settings, { x: 40, y: 400, vx: 200, vy: 0, radius: 5 }, 3, { width: 4000 });
    return Math.max(...jointsOf(body.snapshot(settings, head, true)).map(([, y]) => Math.abs(y - 400)));
  };
  assert.ok(sideways('off') < 1e-6);
  assert.ok(sideways('one') > 2, `reach ${sideways('one')}`);
});

test('after the Ball was away, or a jump longer than the body, it lies straight behind', () => {
  const settings = crawler({ ballCrawlerBuild: 'slender' });
  const body = new BallCrawler();
  run(body, settings, { x: 100, y: 100, vx: 0, vy: 150, radius: 20 }, 1);
  body.after(DT, settings, { x: 100, y: 300, vx: 0, vy: 0, radius: 20 }, false);
  const back = { x: 250, y: 600, vx: 0, vy: 0, radius: 20 };
  body.after(DT, settings, back, true);
  const joints = jointsOf(body.snapshot(settings, back, true));
  // Straight behind the last heading (down), so up the screen from the head.
  for (const [x, y] of joints) assert.ok(Math.abs(x - 250) < 1e-9 && y <= 600 + 1e-9);
});

test('both ends: Size 2 and 200, every build and wave, a fast flick at the walls', () => {
  for (const radius of [2, 200]) {
    for (const build of BUILDS) {
      for (const wave of ['off', 'twoDeep']) {
        const settings = crawler({ ballCrawlerBuild: build, ballCrawlerWave: wave });
        const body = new BallCrawler();
        const head = run(body, settings, { x: 180, y: 400, vx: 4000, vy: -2500, radius: Math.min(radius, 170) }, 3);
        const snapshot = body.snapshot(settings, head, true);
        for (const value of snapshot.joints) assert.ok(Number.isFinite(value), `${radius} ${build} ${wave}`);
        for (const value of snapshot.squirm) assert.ok(Number.isFinite(value));
      }
    }
  }
});

test('the Ball crawler is saved with a work; old works load without it', () => {
  const settings = crawler({ ballCrawlerBuild: 'thin', ballCrawlerSkin: 'snake', ballCrawlerPattern: 'stripes', ballCrawlerSquirm: false, ballCrawlerWave: 'two' });
  const loaded = normalizePresetSettings(presetFromSettings(settings));
  for (const key of ['ballShape', 'ballCrawlerBuild', 'ballCrawlerSkin', 'ballCrawlerPattern', 'ballCrawlerSquirm', 'ballCrawlerWave']) {
    assert.equal(loaded[key], settings[key], key);
  }
  const old = normalizePresetSettings({ ballShape: 'fish' });
  assert.equal(old.ballShape, 'fish');
  assert.equal(old.ballCrawlerBuild, DEFAULT_SETTINGS.ballCrawlerBuild);
  assert.equal(normalizePresetSettings({ ballShape: 'worm' }).ballShape, DEFAULT_SETTINGS.ballShape);
});
