// The sample page of clear glass (`glass-samples.html`): the three edges side
// by side, on three marbles, and the levels of `Glass`. Plain Canvas 2D over
// the app's own pictures, so it also shows how to use them without Pixi.

import { CLEAR_EDGES, dotMarblePictures, type DotMarbleName, type GlassEdge, type GlassLook } from '../render/dotMarble';
import type { SkinPixels } from '../render/skinPaint';
import './glassSamples.css';

const MARBLES: readonly DotMarbleName[] = ['catseye', 'swirl', 'glass'];
const TEXTURE = 256;

const percent = (value: number) => `${Math.round(value * 100)}%`;
const recipe = ({ rim, from, light, shade }: (typeof CLEAR_EDGES)['faint' | 'bright']) =>
  `縁の不透明度 ${percent(rim)}、半径の ${percent(from)} から外、白へ ${percent(light)}、影 ${percent(shade)}`;
const EDGES: readonly { edge: GlassEdge; name: string; text: string }[] = [
  { edge: 'faint', name: 'Faint', text: `縁をほぼ消す。いちばん透明で、模様と光だけが浮かぶ。${recipe(CLEAR_EDGES.faint)}。` },
  { edge: 'bright', name: 'Bright', text: `玉の色の細く柔らかい光の輪を残す。透明なまま丸さがわかる。${recipe(CLEAR_EDGES.bright)}。` },
  { edge: 'dark', name: 'Dark（試作の Before）', text: '濃い縁と黒い影を残す。中心だけが澄み、暗く重いガラスに見える。' },
];

const TABLES: Record<string, (context: CanvasRenderingContext2D, width: number, height: number) => void> = {
  '黒い台': () => {},
  しま模様: (context, width, height) => {
    context.strokeStyle = '#7d8ea0';
    context.lineWidth = height / 40;
    for (let x = -height; x < width; x += height / 9) {
      context.beginPath();
      context.moveTo(x, height);
      context.lineTo(x + height, 0);
      context.stroke();
    }
  },
  明るい台: (context, width, height) => {
    context.fillStyle = '#d9d3c7';
    context.fillRect(0, 0, width, height);
  },
};

const state = { density: 0, size: 100, color: '#2f7bff', table: '黒い台', spin: true };

function toCanvas(pixels: SkinPixels) {
  const canvas = document.createElement('canvas');
  canvas.width = pixels.size;
  canvas.height = pixels.size;
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.rgba), pixels.size, pixels.size), 0, 0);
  return canvas;
}

// The pattern is painted in greys; multiplied by the marble's colour, its own
// alpha kept.
function tinted(pattern: HTMLCanvasElement, color: string) {
  const context = pattern.getContext('2d')!;
  const alpha = document.createElement('canvas');
  alpha.width = pattern.width;
  alpha.height = pattern.height;
  alpha.getContext('2d')!.drawImage(pattern, 0, 0);
  context.globalCompositeOperation = 'multiply';
  context.fillStyle = color;
  context.fillRect(0, 0, pattern.width, pattern.height);
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(alpha, 0, 0);
  context.globalCompositeOperation = 'source-over';
  return pattern;
}

type Marble = { pattern: HTMLCanvasElement; light: HTMLCanvasElement; discRadius: number };

function paintMarble(name: DotMarbleName, look: GlassLook, color: string): Marble {
  const pictures = dotMarblePictures(name, 'tint', TEXTURE, true, 0, look);
  return {
    pattern: tinted(toCanvas(pictures.pattern), color),
    light: toCanvas(pictures.light),
    discRadius: pictures.pattern.discRadius,
  };
}

// The pattern turns, the light stays.
function drawMarble(context: CanvasRenderingContext2D, marble: Marble, x: number, y: number, radius: number, angle: number) {
  const scale = radius / marble.discRadius;
  const half = TEXTURE / 2;
  context.save();
  context.translate(x, y);
  context.scale(scale, scale);
  context.save();
  context.rotate(angle);
  context.drawImage(marble.pattern, -half, -half);
  context.restore();
  context.drawImage(marble.light, -half, -half);
  context.restore();
}

type View = { canvas: HTMLCanvasElement; marbles: Marble[]; paint: () => Marble[]; overlap: boolean };
const views: View[] = [];

function addView(parent: HTMLElement, caption: string, text: string, width: number, height: number, overlap: boolean, paint: () => Marble[]) {
  const figure = document.createElement('figure');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const legend = document.createElement('figcaption');
  const title = document.createElement('b');
  title.textContent = caption;
  legend.append(title, document.createElement('br'), text);
  figure.append(canvas, legend);
  parent.append(figure);
  views.push({ canvas, marbles: [], paint, overlap });
}

const samples = document.querySelector<HTMLElement>('#samples')!;
for (const { edge, name, text } of EDGES) {
  addView(samples, name, text, 520, 620, true, () => [
    ...MARBLES.map((marble) => paintMarble(marble, { density: state.density, edge }, state.color)),
    paintMarble('swirl', { density: state.density, edge }, '#ffb13b'),
  ]);
}
const levels = document.querySelector<HTMLElement>('#levels')!;
for (const density of [0, 0.15, 0.3, 0.5, 0.75, 1]) {
  addView(levels, percent(density), density === 0.3 ? '粒の標準' : '', 200, 200, false, () => [
    paintMarble('catseye', { density, edge: 'faint' }, state.color),
  ]);
}

function repaint() {
  for (const view of views) {
    view.marbles = view.paint();
  }
}

function drawView({ canvas, marbles, overlap }: View, angle: number) {
  const context = canvas.getContext('2d')!;
  const { width, height } = canvas;
  context.fillStyle = '#05070b';
  context.fillRect(0, 0, width, height);
  TABLES[state.table](context, width, height);
  if (!overlap) {
    drawMarble(context, marbles[0], width / 2, height / 2, width * 0.42, angle);
    return;
  }
  const radius = (state.size / 100) * 95;
  const places = [[0.28, 0.22], [0.72, 0.22], [0.28, 0.7]] as const;
  places.forEach(([x, y], index) => drawMarble(context, marbles[index], width * x, height * y, radius, angle));
  // A pair that overlaps: the one below shows through the glass above.
  drawMarble(context, marbles[3], width * 0.72, height * 0.7 - radius * 0.45, radius, -angle);
  drawMarble(context, marbles[0], width * 0.72, height * 0.7 + radius * 0.45, radius, angle);
}

const controls = document.querySelector<HTMLFormElement>('#controls')!;
function control<T extends HTMLElement>(label: string, element: T, ...more: HTMLElement[]) {
  const wrap = document.createElement('label');
  wrap.append(label, element, ...more);
  controls.append(wrap);
  return element;
}
function slider(label: string, min: number, value: number, change: (value: number) => void) {
  const input = document.createElement('input');
  const output = document.createElement('output');
  Object.assign(input, { type: 'range', min: String(min), max: '100', step: '5', value: String(value) });
  output.textContent = `${value}%`;
  input.addEventListener('input', () => {
    output.textContent = `${input.value}%`;
    change(Number(input.value));
  });
  control(label, input, output);
}
slider('ガラスの濃さ', 0, 0, (value) => {
  state.density = value / 100;
  repaint();
});
slider('大きさ', 10, 100, (value) => {
  state.size = value;
});
const table = control('背景', document.createElement('select'));
table.append(...Object.keys(TABLES).map((name) => new Option(name)));
table.addEventListener('change', () => {
  state.table = table.value;
});
const color = control('色', document.createElement('input'));
Object.assign(color, { type: 'color', value: state.color });
color.addEventListener('input', () => {
  state.color = color.value;
  repaint();
});
const spin = control('回す', document.createElement('input'));
Object.assign(spin, { type: 'checkbox', checked: true });
spin.addEventListener('change', () => {
  state.spin = spin.checked;
});

let angle = 0.35;
let last = performance.now();
function frame(now: number) {
  angle += state.spin ? ((now - last) / 1000) * 0.6 : 0;
  last = now;
  views.forEach((view) => drawView(view, angle));
  requestAnimationFrame(frame);
}
repaint();
requestAnimationFrame(frame);
