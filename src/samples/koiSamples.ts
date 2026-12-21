// The koi trial (`koi-samples.html`): a school in a pond, drawn by the app's
// own fish mesh, with the koi list of the Particles card
// (`app/koiPicker.ts`) and buttons for the trial; below, each coat close up. No physics: the fish only wander.

import { Application } from 'pixi.js';
import '../app/koiPicker.css';
import { koiPicker } from '../app/koiPicker';
import { CLASSIC_FISH, KOI_FISH } from '../render/fishBody';
import { FishMesh, paintCoat } from '../render/fishMesh';
import { koiPainter } from '../render/koiPaint';
import { speedFactor } from '../render/motionFx';
import { dealtCoat, KOI_COATS, type KoiCoat } from '../sim/koi';
import './koiSamples.css';

const DESIGNS = 6;
const FISH = 48;
const state = {
  coats: ['kohaku', 'showa', 'ogon'] as KoiCoat[],
  form: KOI_FISH,
  ginrin: false,
  size: 9,
  draw: 0,
};

const NAMES: Record<KoiCoat, string> = {
  kohaku: '紅白（赤白まだら）',
  four: '1匹に赤・黒・白・金',
  showa: '昭和三色（赤・黒・白）',
  hiutsuri: '緋写り（オレンジ・黒）',
  shiro: '白写り（白・黒）',
  orange: 'オレンジ黄金（オレンジ）',
  ogon: '山吹黄金（金）',
  platinum: 'プラチナ黄金（プラチナ）',
  karasu: '烏鯉（黒）',
  wild: '野鯉（緑灰色）',
};
const app = new Application();
const pond = document.querySelector<HTMLElement>('#pond')!;
await app.init({
  preference: 'webgl',
  resizeTo: pond,
  background: '#05070b',
  antialias: true,
  resolution: Math.min(window.devicePixelRatio || 1, 2),
  autoDensity: true,
});
pond.append(app.canvas);

let mesh: FishMesh | null = null;
const painted = new Map<string, HTMLCanvasElement>();
function picture(coat: KoiCoat, design: number) {
  const key = `${coat} ${design}`;
  const made = painted.get(key)
    ?? paintCoat(koiPainter(coat, state.draw * DESIGNS + design + 1, state.ginrin, state.form), state.form);
  painted.set(key, made);
  return made;
}
const school = () => Array.from({ length: state.coats.length * DESIGNS }, (_, index) => {
  const { coat, design } = dealtCoat(index, state.coats, DESIGNS);
  return picture(coat, design);
});

// Another form, scales or draw.
function paintSchool() {
  mesh?.destroy();
  painted.clear();
  mesh = new FishMesh(school(), state.form);
  mesh.draw(100);
  app.stage.addChild(mesh.view);
}

const fish = Array.from({ length: FISH }, () => ({
  x: Math.random() * app.screen.width,
  y: Math.random() * app.screen.height,
  heading: Math.random() * Math.PI * 2,
  bend: 0,
  speed: 25 + Math.random() * 45,
  size: 0.8 + Math.random() * 0.4,
}));

app.ticker.add((ticker) => {
  const seconds = Math.min(ticker.deltaMS / 1000, 0.05);
  const { width, height } = app.screen;
  mesh!.setCount(FISH);
  fish.forEach((one, index) => {
    // Wander; near an edge, turn toward the middle.
    one.bend += (Math.random() - 0.5) * 6 * seconds - one.bend * 0.8 * seconds;
    const margin = 5 * state.size;
    let turn = one.bend;
    if (one.x < margin || one.y < margin || one.x > width - margin || one.y > height - margin) {
      const home = Math.atan2(height / 2 - one.y, width / 2 - one.x);
      turn = 1.6 * Math.sin(home - one.heading);
    }
    one.heading += turn * seconds;
    one.x = Math.max(0, Math.min(width, one.x + Math.cos(one.heading) * one.speed * seconds));
    one.y = Math.max(0, Math.min(height, one.y + Math.sin(one.heading) * one.speed * seconds));
    mesh!.setFish(index, one.x, one.y, state.size * one.size, 0xffffffff, speedFactor(one.speed), one.heading);
  });
  mesh!.finishFrame();
});

const controls = document.querySelector<HTMLElement>('#controls')!;
controls.append(koiPicker(() => state.coats, (coats) => {
  state.coats = coats;
  mesh!.setPictures(school());
}).view);

// Buttons.
const refresh: Array<() => void> = [];
function row(title: string, choices: Array<{ label: string; on?: () => boolean; pick: () => void }>) {
  const line = document.createElement('div');
  line.className = 'row';
  const name = document.createElement('span');
  name.textContent = title;
  line.append(name);
  for (const { label, on, pick } of choices) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => {
      pick();
      refresh.forEach((update) => update());
    });
    refresh.push(() => {
      if (on) {
        button.setAttribute('aria-pressed', `${on()}`);
      }
    });
    line.append(button);
  }
  controls.append(line);
}
const choice = <K extends keyof typeof state>(key: K, value: (typeof state)[K], label: string) => ({
  label,
  on: () => JSON.stringify(state[key]) === JSON.stringify(value),
  pick: () => {
    state[key] = value;
  },
});
const repaint = () => {
  paintSchool();
  paintGallery();
};
row('形', [KOI_FISH, CLASSIC_FISH].map((form) => ({
  label: form === KOI_FISH ? '新しい形（写真から）' : '今の形',
  on: () => state.form === form,
  pick: () => {
    state.form = form;
    repaint();
  },
})));
row('鱗', [false, true].map((ginrin) => ({
  label: ginrin ? '銀鱗（光る鱗）' : 'ふつう',
  on: () => state.ginrin === ginrin,
  pick: () => {
    state.ginrin = ginrin;
    repaint();
  },
})));
row('大きさ', [choice('size', 4, '小'), choice('size', 9, '中'), choice('size', 20, '大')]);
row('模様', [{
  label: '引き直す',
  pick: () => {
    state.draw += 1;
    repaint();
  },
}]);

const gallery = document.querySelector<HTMLElement>('#gallery')!;
function paintGallery() {
  gallery.replaceChildren(...KOI_COATS.map((coat) => {
    const figure = document.createElement('figure');
    const grid = document.createElement('div');
    grid.className = 'fish';
    grid.append(...[0, 1, 2, 3].map((design) => picture(coat, design)));
    const caption = document.createElement('figcaption');
    caption.textContent = NAMES[coat];
    figure.append(caption, grid);
    return figure;
  }));
}

paintSchool();
paintGallery();
refresh.forEach((update) => update());
