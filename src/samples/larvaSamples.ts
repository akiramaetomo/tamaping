// The larva trial (`larva-samples.html`): soft creatures that crawl over each
// other (`sim/softCrowd.ts`), drawn by `render/larvaPaint.ts`, with buttons
// for the choices of the spec; below, one larva close up. No Ball, no sound.
// Spec: `Proposed: soft creatures that crawl over each other`; rows `蛇行` and
// `進み方`: `Proposed: Sway and a pulsed crawl for the soft creatures`; rows
// `速さ`, `蛇行` `深く` and `波打ち`: `Step 1b, the snake`; `蛇行` `胴から`:
// `Step 1c, a swing that grows along the body`; `体形` `細い`, rows `皮膚` and
// `模様`: `Proposed: step 2, a smooth parasite skin and a snake skin`; row
// `波の数`: `Step 2b, two waves along the body`.

import { buildInfoLines, currentBuildInfo } from '../app/buildInfo';
import { drawLarva, LARVA_BODY, larvaTone, type LarvaForm, type LarvaLook, type LarvaSkin, type SnakePattern } from '../render/larvaPaint';
import { BODY_SWING, bodyWaveShape, PULSE_DEPTH, SoftCrowd, SQUIRM_STRIDE, SWAY_ANGLE, SWAY_DEEP, WANDER_CALM, WAVE_BEND_DEEP, type SoftReach } from '../sim/softCrowd';
import './larvaSamples.css';

// The scene of the spec's probe: radius 12, own speed 20 px/s, 3 /s. Row
// `速さ` `速く`: 150 px/s, about one length of the long build a second.
const RADIUS = 12;
const CRAWL = 20;
const CRAWL_FAST = 150;
const RESISTANCE = 3;
// Seconds over which the "on top" marks come and go, so they never pop.
const LIFT_EASE = 0.25;
const STEP = 1 / 60;
// The swing of the head's course; `body` swings the body instead (`BODY_SWING`).
const SWAY = { off: 0, gentle: SWAY_ANGLE / 2, snake: SWAY_ANGLE, deep: SWAY_DEEP, body: 0 };

const state = {
  count: 30,
  reach: 'head' as SoftReach,
  mark: 'shadow' as 'none' | 'shadow' | 'grow',
  form: 'slender' as LarvaForm,
  skin: 'larva' as LarvaSkin,
  pattern: 'plain' as SnakePattern,
  turns: true,
  sway: 'off' as 'off' | 'gentle' | 'snake' | 'deep' | 'body',
  pulse: false,
  waveCount: 'one' as 'one' | 'two' | 'twoDeep',
  fast: false,
  waves: true,
  calm: false,
  paused: false,
};

const field = document.querySelector<HTMLElement>('#field')!;
const canvas = document.querySelector<HTMLCanvasElement>('#crowd')!;
const ctx = canvas.getContext('2d')!;
const status = document.querySelector<HTMLElement>('#status')!;
let width = 0;
let height = 0;
let ratio = 1;

function fit(target: HTMLCanvasElement) {
  ratio = Math.min(window.devicePixelRatio || 1, 2);
  const box = target.getBoundingClientRect();
  target.width = Math.round(box.width * ratio);
  target.height = Math.round(box.height * ratio);
  return box;
}

function resize() {
  const box = fit(canvas);
  width = box.width;
  height = box.height;
  drawClose();
}

let crowd: SoftCrowd;
let lift: Float64Array;
let looks: Array<Pick<LarvaLook, 'tone'>>;
function restart() {
  crowd = new SoftCrowd(state.count, RADIUS, crawl(), width, height, Math.random, LARVA_BODY[state.form]);
  lift = new Float64Array(state.count);
  recolour();
}

function recolour() {
  looks = Array.from({ length: state.count }, () => ({ tone: tone() }));
}

// The body's wave (radii): `1つ` the first, the deep sway's wavelength at
// `BODY_SWING`; `2つ` two waves, bends at the rope's limit; `2つ・深く` two
// waves, tighter bends.
function bodyShape() {
  if (state.sway !== 'body') return { reach: 0, wavelength: 0 };
  if (state.waveCount === 'one') return { reach: BODY_SWING, wavelength: 0 };
  const body = LARVA_BODY[state.form];
  return bodyWaveShape(body, 2, state.waveCount === 'two' ? body.spacing / body.maxBend : WAVE_BEND_DEEP);
}

function crawl() {
  return state.fast ? CRAWL_FAST : CRAWL;
}

function tone(): [number, number, number] {
  return larvaTone(state.skin, state.pattern, Math.random);
}

let time = 0;
let carry = 0;
let last = performance.now();
let frames = 0;
let fps = 0;
let fpsSince = last;
function frame(now: number) {
  const seconds = Math.min((now - last) / 1000, 0.1);
  last = now;
  frames += 1;
  if (now - fpsSince > 1000) {
    fps = (frames * 1000) / (now - fpsSince);
    frames = 0;
    fpsSince = now;
  }
  if (!state.paused) {
    time += seconds;
    carry += seconds;
    const params = {
      resistance: state.reach === 'off' ? 0 : RESISTANCE,
      reach: state.reach,
      crawl: crawl(),
      turns: state.turns,
      sway: SWAY[state.sway],
      undulate: bodyShape().reach,
      bodyWave: bodyShape().wavelength,
      pulse: state.pulse ? PULSE_DEPTH : 0,
      wander: state.calm ? WANDER_CALM : 1,
      width,
      height,
    };
    for (let steps = 0; carry >= STEP && steps < 4; steps += 1) {
      crowd.step(STEP, params);
      carry -= STEP;
    }
    carry = Math.min(carry, STEP);
    const ease = 1 - Math.exp(-seconds / LIFT_EASE);
    for (let i = 0; i < crowd.count; i += 1) {
      lift[i] += (crowd.onTop[i] - lift[i]) * ease;
    }
  }

  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.fillStyle = '#0b0e12';
  ctx.fillRect(0, 0, width, height);
  for (const i of crowd.drawOrder()) {
    drawLarva(ctx, crowd.joints, i, crowd.radius[i], {
      ...looks[i],
      squirm: crowd.squirm[i],
      waves: state.waves,
      lift: lift[i],
      shadow: state.mark !== 'none',
      grow: state.mark === 'grow',
      form: state.form,
      skin: state.skin,
      pattern: state.pattern,
      pixelRatio: ratio,
    });
  }
  showStatus();
  requestAnimationFrame(frame);
}

function showStatus() {
  let speed = 0;
  for (let i = 0; i < crowd.count; i += 1) {
    speed += Math.hypot(crowd.vx[i], crowd.vy[i]);
  }
  const info = buildInfoLines(currentBuildInfo(), 'none', location.search, window.isSecureContext);
  status.textContent = [
    `${info[0]} ${info[1] ?? ''}`,
    `larva n=${crowd.count} reach=${state.reach} resistance=${state.reach === 'off' ? 0 : RESISTANCE}/s crawl=${crawl()}px/s mark=${state.mark} form=${state.form} skin=${state.skin}${state.skin === 'snake' ? `:${state.pattern}` : ''} turns=${state.turns ? 'on' : 'off'} sway=${state.sway === 'body' ? `body${+bodyShape().reach.toFixed(2)}r wave=${state.waveCount === 'one' ? 'deep' : `${+bodyShape().wavelength.toFixed(2)}r`}` : `${SWAY[state.sway]}rad`} pulse=${state.pulse ? PULSE_DEPTH : 0} waves=${state.waves ? 'on' : 'off'} wander=${state.calm ? WANDER_CALM : 1}`,
    `speed=${Math.round((speed / crowd.count / crawl()) * 100)}% touching=${crowd.touching.size} fps=${Math.round(fps)}`,
  ].join('\n');
}

// Buttons.
const controls = document.querySelector<HTMLElement>('#controls')!;
const refresh: Array<() => void> = [];
// English under each Japanese label (the user, 2026-12-20), with the app's
// names where the row has one in the app (`Shape` `Crawler` and the
// Particles card's `Details`). Keys: the row's title, or `title:label` with
// the `（前）`/`（新）` marks left out.
const ENGLISH: Record<string, string> = {
  抵抗: 'Resistance', '抵抗:なし': 'Off', '抵抗:頭だけ': 'Head', '抵抗:全身': 'Whole body',
  上の印: 'Top mark', '上の印:なし': 'None', '上の印:影': 'Shadow', '上の印:影＋少し大きく': 'Shadow, larger',
  体形: 'Build', '体形:ずんぐり': 'Stout', '体形:細長い': 'Slender', '体形:長い': 'Long', '体形:細い': 'Thin', '体形:糸状': 'Thread',
  皮膚: 'Skin', '皮膚:幼虫': 'Larva', '皮膚:寄生虫': 'Parasite', '皮膚:蛇': 'Snake', '皮膚:青虫': 'Caterpillar',
  模様: 'Pattern', '模様:無地': 'Plain', '模様:縞': 'Stripes', '模様:斑': 'Blotches',
  ゆらぎ: 'Wander', 'ゆらぎ:あり': 'Normal', 'ゆらぎ:少なく': 'Low',
  曲がり: 'Sharp turns', '曲がり:ゆらぐだけ': 'Off', '曲がり:ときどき急に': 'On',
  速さ: 'Crawl', '速さ:ゆっくり': `${CRAWL} px/s`, '速さ:速く': `${CRAWL_FAST} px/s`,
  蛇行: 'Sway', '蛇行:なし': 'Off', '蛇行:ゆるく': 'Gentle', '蛇行:蛇': 'Snake', '蛇行:深く': 'Deep', '蛇行:胴から': 'Body wave',
  波の数: 'Body wave', '波の数:1つ': 'One', '波の数:2つ': 'Two', '波の数:2つ・深く': 'Two deep',
  進み方: 'Pulse', '進み方:なめらか': 'Off', '進み方:脈打つ': 'On',
  波打ち: 'Squirm', '波打ち:あり': 'On', '波打ち:なし': 'Off',
  数: 'Count',
  ':一時停止': 'Pause', ':最初から': 'Restart',
};

// A Japanese label with its English below it.
// The marks `（前）`/`（新）` in a smaller type, so rows stay inside 360 px.
function labelled(element: HTMLElement, japanese: string, key: string) {
  element.textContent = '';
  for (const part of japanese.split(/(（[前新]）)/)) {
    if (!part) continue;
    if (/^（[前新]）$/.test(part)) {
      const mark = document.createElement('span');
      mark.className = 'mark';
      mark.textContent = part;
      element.append(mark);
    } else {
      element.append(part);
    }
  }
  const english = ENGLISH[key.replace(/（[前新]）/g, '')];
  if (!english) return;
  const line = document.createElement('small');
  line.className = 'en';
  line.textContent = english;
  element.append(line);
}

function row(title: string, choices: Array<{ label: string; on?: () => boolean; pick: () => void }>, shown?: () => boolean) {
  const line = document.createElement('div');
  line.className = 'row';
  const name = document.createElement('span');
  labelled(name, title, title);
  line.append(name);
  for (const { label, on, pick } of choices) {
    const button = document.createElement('button');
    button.type = 'button';
    labelled(button, label, `${title}:${label}`);
    button.addEventListener('click', () => {
      pick();
      refresh.forEach((update) => update());
    });
    refresh.push(() => {
      if (on) button.setAttribute('aria-pressed', `${on()}`);
    });
    line.append(button);
  }
  if (shown) refresh.push(() => { line.hidden = !shown(); });
  controls.append(line);
}
row('抵抗', ([['off', 'なし'], ['head', '頭だけ'], ['body', '全身']] as const).map(([reach, label]) => ({
  label,
  on: () => state.reach === reach,
  pick: () => {
    state.reach = reach;
  },
})));
row('上の印', ([['none', 'なし'], ['shadow', '影'], ['grow', '影＋少し大きく']] as const).map(([mark, label]) => ({
  label,
  on: () => state.mark === mark,
  pick: () => {
    state.mark = mark;
    drawClose();
  },
})));
row('体形', ([['round', 'ずんぐり'], ['slender', '細長い'], ['long', '長い'], ['thin', '細い'], ['thread', '糸状（新）']] as const).map(([form, label]) => ({
  label,
  on: () => state.form === form,
  pick: () => {
    state.form = form;
    restart();
    drawClose();
  },
})));
row('皮膚', ([['larva', '幼虫（前）'], ['parasite', '寄生虫（新）'], ['snake', '蛇（新）'], ['caterpillar', '青虫（新）']] as const).map(([skin, label]) => ({
  label,
  on: () => state.skin === skin,
  pick: () => {
    state.skin = skin;
    recolour();
    closeTone = tone();
    drawClose();
  },
})));
row('模様', ([['plain', '無地'], ['stripes', '縞'], ['blotches', '斑']] as const).map(([pattern, label]) => ({
  label,
  on: () => state.pattern === pattern,
  pick: () => {
    state.pattern = pattern;
    recolour();
    closeTone = tone();
    drawClose();
  },
})), () => state.skin === 'snake');
row('ゆらぎ', [
  { label: 'あり（前）', on: () => !state.calm, pick: () => { state.calm = false; } },
  { label: '少なく（新）', on: () => state.calm, pick: () => { state.calm = true; } },
]);
row('曲がり', [
  { label: 'ゆらぐだけ（前）', on: () => !state.turns, pick: () => { state.turns = false; } },
  { label: 'ときどき急に（新）', on: () => state.turns, pick: () => { state.turns = true; } },
]);
row('速さ', [
  { label: 'ゆっくり（前）', on: () => !state.fast, pick: () => { state.fast = false; } },
  { label: '速く（新）', on: () => state.fast, pick: () => { state.fast = true; } },
]);
row('蛇行', ([['off', 'なし'], ['gentle', 'ゆるく'], ['snake', '蛇'], ['deep', '深く'], ['body', '胴から（新）']] as const).map(([sway, label]) => ({
  label,
  on: () => state.sway === sway,
  pick: () => {
    state.sway = sway;
  },
})));
row('波の数', ([['one', '1つ（前）'], ['two', '2つ（新）'], ['twoDeep', '2つ・深く（新）']] as const).map(([waveCount, label]) => ({
  label,
  on: () => state.waveCount === waveCount,
  pick: () => {
    state.waveCount = waveCount;
  },
})), () => state.sway === 'body');
row('進み方', [
  { label: 'なめらか（前）', on: () => !state.pulse, pick: () => { state.pulse = false; } },
  { label: '脈打つ（新）', on: () => state.pulse, pick: () => { state.pulse = true; } },
]);
row('波打ち', [
  { label: 'あり（前）', on: () => state.waves, pick: () => { state.waves = true; drawClose(); } },
  { label: 'なし（新）', on: () => !state.waves, pick: () => { state.waves = false; drawClose(); } },
]);
row('数', [10, 30, 100].map((count) => ({
  label: `${count}匹`,
  on: () => state.count === count,
  pick: () => {
    state.count = count;
    restart();
  },
})));
row('', [
  { label: '一時停止', on: () => state.paused, pick: () => { state.paused = !state.paused; } },
  { label: '最初から', pick: restart },
]);

// Close up: straight, curled into a hook, and one lying across another.
const close = document.querySelector<HTMLCanvasElement>('#close')!;
const closeCtx = close.getContext('2d')!;
// Radius in the close up: the slender body is longer, so drawn smaller.
const CLOSE_RADIUS = { round: 26, slender: 20, long: 12, thin: 12, thread: 7 };
// Lays body `i` from its head at (x, y), heading `angle`; joint `k` bends
// by `bend(k)` against the one before.
function pose(crowd: SoftCrowd, i: number, x: number, y: number, angle: number, bend: (k: number) => number) {
  const { joints: n, spacing } = crowd.body;
  crowd.place(i, x, y, angle);
  let a = angle + Math.PI;
  let px = x;
  let py = y;
  for (let k = 1; k < n; k += 1) {
    a += k > 1 ? bend(k) : 0;
    px += Math.cos(a) * spacing * crowd.radius[i];
    py += Math.sin(a) * spacing * crowd.radius[i];
    crowd.joints[(i * n + k) * 2] = px;
    crowd.joints[(i * n + k) * 2 + 1] = py;
  }
}
// The close up's colour, drawn again when the skin changes.
let closeTone: [number, number, number] = [236, 226, 200];
function drawClose(at = 0) {
  const box = fit(close);
  const w = box.width;
  const h = box.height;
  const radius = CLOSE_RADIUS[state.form];
  const body = LARVA_BODY[state.form];
  const still = new SoftCrowd(4, radius, 0, w, h, Math.random, body);
  const length = (body.joints - 1) * body.spacing * radius;
  // The hook: the front half bent as hard as the body allows, the rest straight.
  const bendJoints = Math.ceil(Math.PI / (body.maxBend * 0.85));
  pose(still, 0, w * 0.06, h * 0.22, Math.PI, () => 0);
  pose(still, 1, w * 0.06 + length * 0.45, h * 0.62, Math.PI * 1.5, (k) => (k <= bendJoints ? -body.maxBend * 0.85 : 0));
  pose(still, 2, w * 0.5, h * 0.5, Math.PI, () => -0.02);
  pose(still, 3, w * 0.5 + length * 0.5, h / 2 - length / 2, -Math.PI * 0.5, () => 0.02);
  closeCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
  closeCtx.fillStyle = '#0b0e12';
  closeCtx.fillRect(0, 0, w, h);
  const lifted = [0, 0, 0, 1];
  for (let i = 0; i < 4; i += 1) {
    drawLarva(closeCtx, still.joints, i, radius, {
      // The squirm at the crowd's first pace, each a little apart.
      squirm: 2 * Math.PI * (at / ((SQUIRM_STRIDE * RADIUS) / CRAWL) + i * 0.27),
      waves: state.waves,
      tone: state.skin === 'larva' ? [236, 226, 200] : closeTone,
      lift: lifted[i],
      shadow: state.mark !== 'none',
      grow: state.mark === 'grow',
      form: state.form,
      skin: state.skin,
      pattern: state.pattern,
      pixelRatio: ratio,
    });
  }
}
// The close up squirms too, slowly redrawn.
setInterval(() => drawClose(time), 100);

window.addEventListener('resize', resize);
resize();
restart();
refresh.forEach((update) => update());
requestAnimationFrame(frame);
