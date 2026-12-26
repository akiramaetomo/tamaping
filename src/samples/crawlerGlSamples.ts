// The GPU trial beside the canvas (`crawler-gl-samples.html`): fixed poses
// (a wave, a coil lying over itself, one body lying on another) drawn by
// the app's own `CrawlerLayer`, the 2D canvas above and `?crawldraw=gl`
// below, at 1.7, 3 and 3.5 device pixels per unit (about the phone's, the
// PC's and the iPad's; `scales=` for others). `skin=` (larva, caterpillar,
// snake, parasite) and `pattern=` (the snake's: plain, stripes, blotches);
// `tones=1` draws a row of each wave pose from the darkest tone to the
// brightest. `skin=plain` with `rim=` (`Rim %`, default 100) draws each
// body in its own palette colour. Specs: `Proposed: the crawlers drawn on the GPU, a trial` and
// `Proposed: `Caterpillar`, `Snake` and `Parasite` drawn on the GPU`.

import { Application, Container } from 'pixi.js';
import { CrawlerLayer, idRandom, type CrawlerLook } from '../render/crawlerLayer';
import { LARVA_BODY, larvaTone, setCrawlerDrawing, type LarvaForm } from '../render/larvaPaint';
import type { CrawlersSnapshot } from '../sim/crawlers';
import type { CrawlerBuild, CrawlerPattern, CrawlerSkin } from '../sim/settings';

const DEFAULT_SCALES = [1.7, 3, 3.5];
const BUILDS: CrawlerBuild[] = ['stout', 'slender', 'long', 'thin', 'thread'];
const FORMS: Record<CrawlerBuild, LarvaForm> = { stout: 'round', slender: 'slender', long: 'long', thin: 'thin', thread: 'thread' };

const SKINS: CrawlerSkin[] = ['plain', 'larva', 'caterpillar', 'snake', 'parasite'];
// `Plain`: a few dot colours, one per body.
const PLAIN_COLOURS = [0xff6b6b, 0x4dabf7, 0xffd43b, 0x69db7c, 0xda77f2, 0xffffff, 0xff922b];
const PATTERNS: CrawlerPattern[] = ['plain', 'stripes', 'blotches'];

const params = new URLSearchParams(window.location.search);
const skin = (SKINS as string[]).includes(params.get('skin') ?? '') ? params.get('skin') as CrawlerSkin : 'larva';
const pattern = (PATTERNS as string[]).includes(params.get('pattern') ?? '') ? params.get('pattern') as CrawlerPattern : 'plain';
const build = (BUILDS as string[]).includes(params.get('build') ?? '') ? params.get('build') as CrawlerBuild : 'slender';
const radius = Number(params.get('radius')) > 0 ? Number(params.get('radius')) : 10;
const squirm = Number.isFinite(Number(params.get('squirm'))) && params.get('squirm') !== null ? Number(params.get('squirm')) : 1;
const still = params.get('still') === '1';
const tones = params.get('tones') === '1';
// Bodies in the `tones=1` row.
const TONE_ROW = 6;
// `scales=8` or `scales=3,8`: other device pixels per unit, for a close look.
const asked = (params.get('scales') ?? '').split(',').map(Number).filter((v) => v > 0 && v <= 16);
const SCALES = asked.length > 0 ? asked : DEFAULT_SCALES;
// `opacity=0.3`: the crawlers' `Opacity` (0 to 1), as the app passes it.
const opacity = Number(params.get('opacity')) >= 0 && params.get('opacity') !== null ? Math.min(Number(params.get('opacity')), 1) : 1;
// `rim=25`: `Rim %` for `Plain` (5 to 100).
const rim = Number(params.get('rim')) >= 5 && Number(params.get('rim')) <= 100 ? Number(params.get('rim')) : 100;

const body = LARVA_BODY[FORMS[build]];
const joints = body.joints;
const spacing = body.spacing * radius;
const length = (joints - 1) * spacing;

type Pose = { width: number; height: number; bodies: { points: number[]; onTop: boolean }[] };

// Head first, then the joints back to the tail.
function wave(): Pose {
  const amplitude = length * 0.12;
  const points: number[] = [];
  for (let j = 0; j < joints; j += 1) {
    const t = j / (joints - 1);
    points.push(2 * radius + t * length * 0.9, amplitude * 1.6 + amplitude * Math.sin(t * Math.PI * 3));
  }
  return { width: length * 0.9 + 4 * radius, height: amplitude * 3.2 + 2 * radius, bodies: [{ points, onTop: false }] };
}

// One lap and a third, narrowing, so the head lies over the tail.
function coil(): Pose {
  const ring = length / (2 * Math.PI * 1.25);
  const size = 2 * ring + 4 * radius;
  const points: number[] = [];
  for (let j = 0; j < joints; j += 1) {
    const arc = j * spacing;
    const r = ring * (1 - 0.25 * (j / (joints - 1)));
    const angle = arc / ring;
    points.push(size / 2 + r * Math.cos(angle), size / 2 + r * Math.sin(angle));
  }
  return { width: size, height: size, bodies: [{ points, onTop: false }] };
}

// Two bodies crossing; the second lies on the first.
function crossing(): Pose {
  const span = length * 0.75;
  const size = span + 4 * radius;
  const line = (ax: number, ay: number, bx: number, by: number) => {
    const points: number[] = [];
    const d = Math.hypot(bx - ax, by - ay);
    for (let j = 0; j < joints; j += 1) {
      const t = (j * spacing) / d;
      points.push(ax + (bx - ax) * t, ay + (by - ay) * t + Math.sin(t * 5) * radius * 0.6);
    }
    return points;
  };
  const span2 = length / Math.SQRT2;
  return {
    width: size,
    height: size,
    bodies: [
      { points: line(2 * radius, size / 2, 2 * radius + length, size / 2), onTop: false },
      { points: line(size / 2 - span2 / 2 + radius, 2 * radius, size / 2 + span2 / 2 + radius, 2 * radius + span2), onTop: true },
    ],
  };
}

// A hairpin turn at the simulation's bend limit, lying across a straight
// body: the inside of the turn over the lower body, its shadow showing.
function uturn(): Pose {
  const bend = body.maxBend;
  const turnJoints = Math.ceil(Math.PI / bend);
  const straight = Math.max(1, Math.floor((joints - turnJoints) / 2));
  const points: number[] = [];
  let x = 2 * radius;
  let y = 2 * radius;
  let heading = 0;
  for (let j = 0; j < joints; j += 1) {
    points.push(x, y);
    if (j >= straight && j < straight + turnJoints) heading += Math.PI / turnJoints;
    x += Math.cos(heading) * spacing;
    y += Math.sin(heading) * spacing;
  }
  let maxX = 0;
  let maxY = 0;
  for (let j = 0; j < joints; j += 1) {
    maxX = Math.max(maxX, points[j * 2]);
    maxY = Math.max(maxY, points[j * 2 + 1]);
  }
  const width = maxX + 3 * radius;
  const height = maxY + 3 * radius;
  const lower: number[] = [];
  const lx = maxX - 3 * radius;
  for (let j = 0; j < joints; j += 1) lower.push(lx, height - radius - j * Math.min(spacing, (height - 2 * radius) / (joints - 1)));
  return { width, height, bodies: [{ points: lower, onTop: false }, { points, onTop: true }] };
}

function scene(): { snapshot: CrawlersSnapshot; width: number; height: number } {
  const poses = tones ? Array.from({ length: TONE_ROW }, wave) : [wave(), coil(), crossing(), uturn()];
  const height = Math.max(...poses.map((pose) => pose.height));
  const width = poses.reduce((sum, pose) => sum + pose.width, 0);
  const count = poses.reduce((sum, pose) => sum + pose.bodies.length, 0);
  const all = new Float64Array(count * joints * 2);
  const onTop = new Uint8Array(count);
  let x = 0;
  let i = 0;
  for (const pose of poses) {
    for (const item of pose.bodies) {
      for (let j = 0; j < joints; j += 1) {
        all[(i * joints + j) * 2] = x + item.points[j * 2];
        all[(i * joints + j) * 2 + 1] = item.points[j * 2 + 1];
      }
      onTop[i] = item.onTop ? 1 : 0;
      i += 1;
    }
    x += pose.width;
  }
  return {
    width,
    height,
    snapshot: {
      count,
      jointsPerBody: joints,
      joints: all,
      squirm: new Float64Array(count).fill(squirm),
      radius: new Float64Array(count).fill(radius),
      onTop,
      order: Int32Array.from({ length: count }, (_, k) => k),
      ids: tones ? toneIds(count) : Array.from({ length: count }, (_, k) => k),
      build,
    },
  };
}

// Dot ids whose tones run evenly from the darkest to the brightest of the
// first 200 (by the sum of the channels).
function toneIds(count: number) {
  const ranked = Array.from({ length: 200 }, (_, id) => {
    const tone = larvaTone(skin === 'plain' ? 'larva' : skin, pattern, idRandom(id, 1));
    return { id, sum: tone[0] + tone[1] + tone[2] };
  }).sort((a, b) => a.sum - b.sum);
  return Array.from({ length: count }, (_, k) => ranked[Math.round((k / Math.max(count - 1, 1)) * (ranked.length - 1))].id);
}

async function main() {
  const nav = document.getElementById('builds')!;
  const links = (key: string, items: string[], current: string) => {
    for (const item of items) {
      const link = document.createElement('a');
      const next = new URLSearchParams(params);
      next.set(key, item);
      link.href = `?${next}`;
      link.textContent = item;
      if (item === current) link.className = 'on';
      nav.append(link);
    }
    nav.append(document.createTextNode(' | '));
  };
  links('build', BUILDS, build);
  links('skin', SKINS, skin);
  if (skin === 'snake') links('pattern', PATTERNS, pattern);
  if (skin === 'plain') links('rim', ['100', '50', '25'], String(rim));
  const rows = document.getElementById('rows')!;
  const { snapshot, width, height } = scene();
  const look: CrawlerLook = { skin, pattern, squirm: !still };
  const plain = { colourOf: (id: number) => PLAIN_COLOURS[id % PLAIN_COLOURS.length], rim };
  for (const scale of SCALES) {
    const title = document.createElement('h2');
    title.textContent = `${scale} px/unit — 上: canvas (shared) / 下: GPU (gl)`;
    rows.append(title);
    const app = new Application();
    await app.init({ width: Math.ceil(width * scale), height: Math.ceil(2 * height * scale), resolution: 1, background: '#26302a', preference: 'webgl', antialias: false });
    rows.append(app.canvas);
    app.stage.scale.set(scale);
    const top = new CrawlerLayer();
    const below = new CrawlerLayer();
    const lower = new Container();
    lower.y = height;
    lower.addChild(below.view);
    app.stage.addChild(top.view, lower);
    setCrawlerDrawing('shared');
    top.draw(snapshot, width, height, scale, look, opacity, plain);
    setCrawlerDrawing('gl');
    below.draw(snapshot, width, height, scale, look, opacity, plain);
    app.render();
    app.ticker.stop();
  }
  document.body.dataset.ready = '1';
}

void main();
