// The Crawler `Plain` candidates (`crawler-plain-samples.html`): a crowd
// with the trial page's rules (`sim/softCrowd.ts`), drawn by
// `drawPlainCrawler` (`render/larvaPaint.ts`) in the app's dot colours and
// `Glow` (`render/particleColors.ts`), with one button row per choice; below,
// the three outlines side by side. No Ball, no sound; `つつく` knocks every
// head, as the Ball's hit would, to show `Glow`.
// Spec: `Proposed: Plain for the Crawler's Skin`.

import { buildInfoLines, currentBuildInfo } from '../app/buildInfo';
import { drawPlainCrawler, LARVA_BODY, type LarvaForm, type PlainOutline, type PlainSquirm } from '../render/larvaPaint';
import { paletteColor, speedColorToward, vividGlowColor } from '../render/particleColors';
import type { ParticleGlowMode, ParticlePalette } from '../sim/settings';
import { SoftCrowd } from '../sim/softCrowd';
import './larvaSamples.css';
import './crawlerPlainSamples.css';

// The trial page's scene: radius 12, 20 px/s (fast: 150), 3 /s, heads only.
const RADIUS = 12;
const CRAWL = 20;
const CRAWL_FAST = 150;
const RESISTANCE = 3;
const LIFT_EASE = 0.25;
const STEP = 1 / 60;
// The app's default `Vivid`.
const VIVID = 0.85;
// The knock of `つつく` (px/s), about a firm hit of the Ball.
const POKE = 700;

const state = {
  count: 30,
  outline: 'capsule' as PlainOutline,
  squirm: 'shade' as PlainSquirm,
  edge: false,
  palette: 'blue' as ParticlePalette,
  glow: 'gold' as ParticleGlowMode,
  bright: 10,
  rim: 100,
  form: 'slender' as LarvaForm,
  fast: false,
  paused: false,
};

const canvas = document.querySelector<HTMLCanvasElement>('#crowd')!;
const ctx = canvas.getContext('2d')!;
const close = document.querySelector<HTMLCanvasElement>('#close')!;
const closeCtx = close.getContext('2d')!;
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
}

let crowd: SoftCrowd;
let lift: Float64Array;
function restart() {
  crowd = new SoftCrowd(state.count, RADIUS, crawl(), width, height, Math.random, LARVA_BODY[state.form]);
  lift = new Float64Array(state.count);
}

function crawl() {
  return state.fast ? CRAWL_FAST : CRAWL;
}

// The body's colour: the dot's palette colour for its index, moved toward
// `Glow` by the head's speed, as a dot's is.
function colourOf(i: number, speed: number) {
  const base = paletteColor(state.palette, i);
  return state.bright > 0 ? speedColorToward(speed, base, state.bright, vividGlowColor(state.glow, i, VIVID)) : base;
}

let time = 0;
let carry = 0;
let last = performance.now();
let frames = 0;
let fps = 0;
let fpsSince = last;
let drawMs = 0;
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
    const params = { resistance: RESISTANCE, reach: 'head' as const, crawl: crawl(), turns: true, width, height };
    for (let steps = 0; carry >= STEP && steps < 4; steps += 1) {
      crowd.step(STEP, params);
      carry -= STEP;
    }
    carry = Math.min(carry, STEP);
    const ease = 1 - Math.exp(-seconds / LIFT_EASE);
    for (let i = 0; i < crowd.count; i += 1) lift[i] += (crowd.onTop[i] - lift[i]) * ease;
  }

  const started = performance.now();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  for (const i of crowd.drawOrder()) {
    drawPlainCrawler(ctx, crowd.joints, i, crowd.radius[i], {
      squirm: crowd.squirm[i],
      lift: lift[i],
      shadow: true,
      grow: true,
      pixelRatio: ratio,
      colour: colourOf(i, Math.hypot(crowd.vx[i], crowd.vy[i])),
      form: state.form,
      outline: state.outline,
      squirmLook: state.squirm,
      edge: state.edge,
      rim: state.rim,
    });
  }
  drawMs += (performance.now() - started - drawMs) * 0.05;
  drawClose();
  showStatus();
  requestAnimationFrame(frame);
}

function showStatus() {
  const info = buildInfoLines(currentBuildInfo(), 'none', location.search, window.isSecureContext);
  status.textContent = [
    `${info[0]} ${info[1] ?? ''}`,
    `plain n=${crowd.count} outline=${state.outline} squirm=${state.squirm} edge=${state.edge ? 'faint' : 'none'} color=${state.palette} glow=${state.glow} bright=${state.bright}x rim=${state.rim}% form=${state.form} crawl=${crawl()}px/s`,
    `draw=${drawMs.toFixed(1)}ms fps=${Math.round(fps)}`,
  ].join('\n');
}

// The close up: the three outlines, one lane each, gently curved, with the
// other choices as chosen above.
const OUTLINES: Array<[PlainOutline, string, string]> = [
  ['capsule', 'カプセル', 'Capsule'],
  ['slender', '細長い', 'Slender'],
  ['tapered', '先細り', 'Tapered'],
];
let closeCrowd: SoftCrowd | null = null;
let closeKey = '';
function drawClose() {
  const box = close.getBoundingClientRect();
  const w = box.width;
  const h = box.height;
  if (close.width !== Math.round(w * ratio) || close.height !== Math.round(h * ratio)) fit(close);
  const body = LARVA_BODY[state.form];
  const length = (body.joints - 1) * body.spacing;
  // As large as the lane allows, at most twice the crowd's size.
  const radius = Math.min(RADIUS * 2, (w * 0.62) / (length + 2));
  const key = `${state.form}:${w}:${h}`;
  if (!closeCrowd || key !== closeKey) {
    closeKey = key;
    closeCrowd = new SoftCrowd(3, radius, 0, w, h, Math.random, body);
    for (let i = 0; i < 3; i += 1) {
      const y = (h * (i + 0.5)) / 3;
      const x = w * 0.2 + length * radius;
      closeCrowd.place(i, x, y, 0);
      const n = body.joints;
      for (let k = 0; k < n; k += 1) {
        const along = k * body.spacing * radius;
        closeCrowd.joints[(i * n + k) * 2] = x - along;
        closeCrowd.joints[(i * n + k) * 2 + 1] = y + Math.sin((along / (length * radius)) * Math.PI * 1.5) * radius * 0.8;
      }
    }
  }
  closeCtx.setTransform(1, 0, 0, 1, 0, 0);
  closeCtx.clearRect(0, 0, close.width, close.height);
  closeCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
  closeCtx.font = '12px system-ui, sans-serif';
  closeCtx.fillStyle = '#9aa8b8';
  for (let i = 0; i < 3; i += 1) {
    const [outline, japanese, english] = OUTLINES[i];
    const y = (h * (i + 0.5)) / 3;
    closeCtx.fillText(japanese, 6, y - 2);
    closeCtx.fillText(english, 6, y + 12);
    drawPlainCrawler(closeCtx, closeCrowd.joints, i, radius, {
      squirm: time * 3 + i * 0.9,
      lift: 0,
      shadow: false,
      grow: false,
      pixelRatio: ratio,
      colour: colourOf(i, 0),
      form: state.form,
      outline,
      squirmLook: state.squirm,
      edge: state.edge,
      rim: state.rim,
    });
    if (outline === state.outline) {
      closeCtx.fillStyle = '#e8eef6';
      closeCtx.fillText('◀', w - 18, y + 4);
      closeCtx.fillStyle = '#9aa8b8';
    }
  }
}

// Buttons: Japanese with English below (the trial page's way); the app's
// names where the row is an app control.
const controls = document.querySelector<HTMLElement>('#controls')!;
const refresh: Array<() => void> = [];
type Choice = { label: string; english?: string; on?: () => boolean; pick: () => void };

function row(title: string, english: string, choices: Choice[]) {
  const line = document.createElement('div');
  line.className = 'row';
  const name = document.createElement('span');
  name.append(title);
  const en = document.createElement('small');
  en.className = 'en';
  en.textContent = english;
  name.append(en);
  line.append(name);
  for (const choice of choices) {
    const button = document.createElement('button');
    button.type = 'button';
    button.append(choice.label);
    if (choice.english) {
      const small = document.createElement('small');
      small.className = 'en';
      small.textContent = choice.english;
      button.append(small);
    }
    button.addEventListener('click', () => {
      choice.pick();
      refresh.forEach((update) => update());
    });
    refresh.push(() => {
      if (choice.on) button.setAttribute('aria-pressed', `${choice.on()}`);
    });
    line.append(button);
  }
  controls.append(line);
}

function pick<K extends keyof typeof state>(key: K, value: (typeof state)[K], label: string, english?: string, after?: () => void): Choice {
  return {
    label,
    english,
    on: () => state[key] === value,
    pick: () => {
      state[key] = value;
      after?.();
    },
  };
}

row('輪郭', 'Outline', OUTLINES.map(([value, japanese, english]) => pick('outline', value, japanese, english)));
row('波打ち', 'Squirm', [
  pick('squirm', 'width', '幅', 'Width'),
  pick('squirm', 'shade', '幅＋濃淡', 'Width, shade'),
  pick('squirm', 'off', 'なし', 'Off'),
]);
row('縁取り', 'Edge', [pick('edge', false, 'なし', 'None'), pick('edge', true, 'うすく', 'Faint')]);
row('Color', 'app', ([
  ['blue', 'Blue'], ['green', 'Green'], ['yellow', 'Yellow'], ['red', 'Red'], ['pink', 'Pink'],
] as const).map(([value, label]) => pick('palette', value, label)));
row('', '', ([
  ['orange', 'Orange'], ['white', 'White'], ['pastel', 'Pastel'], ['colorful', 'Colorful'],
] as const).map(([value, label]) => pick('palette', value, label)));
row('Glow', 'app', ([
  ['gold', 'Gold'], ['white', 'White'], ['cyan', 'Cyan'], ['pink', 'Pink'],
] as const).map(([value, label]) => pick('glow', value, label)));
row('', '', ([['red', 'Red'], ['green', 'Green'], ['rainbow', 'Rainbow']] as const).map(([value, label]) => pick('glow', value, label)));
row('Bright', 'app', [pick('bright', 0, '0x'), pick('bright', 10, '10x'), pick('bright', 100, '100x')]);
row('Rim %', 'app', [pick('rim', 100, '100%'), pick('rim', 50, '50%'), pick('rim', 25, '25%')]);
row('体形', 'Build', ([
  ['round', 'ずんぐり', 'Stout'], ['slender', '細長い', 'Slender'], ['long', '長い', 'Long'], ['thin', '細い', 'Thin'], ['thread', '糸状', 'Thread'],
] as const).map(([value, japanese, english]) => pick('form', value, japanese, english, restart)));
row('速さ', 'Crawl', [
  pick('fast', false, `${CRAWL}`, 'px/s', restart),
  pick('fast', true, `${CRAWL_FAST}`, 'px/s', restart),
]);
row('数', 'Count', [pick('count', 30, '30', undefined, restart), pick('count', 100, '100', undefined, restart)]);
row('', '', [
  {
    label: 'つつく',
    english: 'Poke',
    pick: () => {
      for (let i = 0; i < crowd.count; i += 1) {
        const a = Math.random() * Math.PI * 2;
        crowd.vx[i] += Math.cos(a) * POKE;
        crowd.vy[i] += Math.sin(a) * POKE;
      }
    },
  },
  { label: '一時停止', english: 'Pause', on: () => state.paused, pick: () => { state.paused = !state.paused; } },
  { label: '最初から', english: 'Restart', pick: restart },
]);

window.addEventListener('resize', resize);
resize();
restart();
refresh.forEach((update) => update());
requestAnimationFrame(frame);
