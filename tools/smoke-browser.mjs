// On-demand browser smoke check for the built app (`npm run smoke`).
//
// Serves `dist/` with `vite preview`, drives an installed Edge or Chrome in
// headless mode over the DevTools protocol, and checks that the app loads,
// draws, opens Settings, browses presets, and keeps its layout at desktop and
// phone widths. No extra dependencies or browser downloads: set
// SMOKE_BROWSER to a Chromium-based browser executable to override the search.
//
// Not covered: sound, touch feel, sensors, and anything that needs a human ear
// or eye. Keep the hands-on checks in docs/testing-guide.md for those.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { preview } from 'vite';
import { connectPage, findBrowser, launchBrowser, sleep, waitFor } from './cdpBrowser.mjs';

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESKTOP = { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false };
const PHONE = { width: 360, height: 800, deviceScaleFactor: 2, mobile: true };

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

// Minimal PNG reader for 8-bit RGB/RGBA screenshots.
function decodePng(buffer) {
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const bitDepth = data[8];
      const colorType = data[9];
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || data[12] !== 0) {
        throw new Error(`Unsupported PNG format (depth ${bitDepth}, color ${colorType})`);
      }
      channels = colorType === 6 ? 4 : 3;
    } else if (type === 'IDAT') {
      idat.push(data);
    }
    offset += 12 + length;
  }

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? pixels[y * stride + x - channels] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const upLeft = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      let value = line[x];
      if (filter === 1) {
        value += left;
      } else if (filter === 2) {
        value += up;
      } else if (filter === 3) {
        value += (left + up) >> 1;
      } else if (filter === 4) {
        const estimate = left + up - upLeft;
        const distLeft = Math.abs(estimate - left);
        const distUp = Math.abs(estimate - up);
        const distUpLeft = Math.abs(estimate - upLeft);
        value += distLeft <= distUp && distLeft <= distUpLeft ? left : distUp <= distUpLeft ? up : upLeft;
      }
      pixels[y * stride + x] = value & 0xff;
    }
  }
  return { width, height, channels, pixels };
}

// Counts pixels that clearly differ from the most common (background) colour.
function countForegroundPixels({ width, height, channels, pixels }) {
  const pixelCount = width * height;
  const histogram = new Map();
  for (let index = 0; index < pixelCount; index += 1) {
    const base = index * channels;
    const key = (pixels[base] << 16) | (pixels[base + 1] << 8) | pixels[base + 2];
    histogram.set(key, (histogram.get(key) ?? 0) + 1);
  }
  const [backgroundKey] = [...histogram.entries()].reduce((best, entry) => (entry[1] > best[1] ? entry : best));
  const background = [(backgroundKey >> 16) & 0xff, (backgroundKey >> 8) & 0xff, backgroundKey & 0xff];

  let count = 0;
  for (let index = 0; index < pixelCount; index += 1) {
    const base = index * channels;
    const diff = Math.abs(pixels[base] - background[0])
      + Math.abs(pixels[base + 1] - background[1])
      + Math.abs(pixels[base + 2] - background[2]);
    if (diff > 48) {
      count += 1;
    }
  }
  return { count, total: pixelCount };
}

const LAYOUT_PROBE = `(() => {
  const rect = (selector) => {
    const element = document.querySelector(selector);
    if (!element || element.hidden) return null;
    const r = element.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  };
  const canvas = document.querySelector('canvas');
  return {
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    canvas: canvas ? { width: canvas.width, height: canvas.height, css: rect('canvas') } : null,
    bar: rect('.front-preset-bar'),
    gear: rect('.settings-button'),
    scale: rect('.view-scale-button'),
    scaleText: document.querySelector('.view-scale-button')?.textContent ?? '',
  };
})()`;

const PANEL_MAX_HEIGHT = `parseFloat(getComputedStyle(document.getElementById('settings-panel')).maxHeight)`;

function overlaps(a, b) {
  return Boolean(a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom);
}

// Clicks the element's centre with real mouse events once the element is what
// a user would hit there: inside the viewport, settled after any transition,
// and not covered by another layer.
async function click(page, selector) {
  const probe = () => page.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return { error: 'missing' };
    const r = element.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    if (!hit || (hit !== element && !element.contains(hit))) {
      return { error: 'covered by ' + (hit ? hit.tagName.toLowerCase() + '.' + hit.className : 'nothing'), x, y };
    }
    return { x, y };
  })()`);
  let target = await probe();
  const deadline = Date.now() + 3000;
  for (;;) {
    await sleep(100);
    const next = await probe();
    const settled = !next.error && !target.error && next.x === target.x && next.y === target.y;
    target = next;
    if (settled || Date.now() > deadline) {
      break;
    }
  }
  if (target.error) {
    throw new Error(`Cannot click ${selector}: ${target.error}`);
  }
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.send('Input.dispatchMouseEvent', { type, x: target.x, y: target.y, button: 'left', clickCount: 1 });
  }
}

async function loadApp(page, url, viewport) {
  await page.send('Emulation.setDeviceMetricsOverride', viewport);
  await page.send('Page.navigate', { url });
  await waitFor('app canvas and front bar', () => page.evaluate(
    `Boolean(document.querySelector('canvas') && document.querySelector('.front-preset-bar') && document.querySelector('.settings-button'))`,
  ));
  // Let a few frames render before measuring.
  await sleep(800);
}

function checkLayout(label, layout) {
  check(`${label}: no horizontal page scroll`, layout.scrollWidth <= layout.innerWidth,
    `scrollWidth ${layout.scrollWidth}, innerWidth ${layout.innerWidth}`);
  check(`${label}: canvas fills the viewport width`,
    Boolean(layout.canvas?.css && Math.abs(layout.canvas.css.width - layout.innerWidth) <= 1),
    layout.canvas?.css ? `css width ${Math.round(layout.canvas.css.width)}` : 'no canvas');
  check(`${label}: front bar, scale button and gear do not overlap`,
    Boolean(layout.bar && layout.gear && layout.scale)
      && !overlaps(layout.bar, layout.gear)
      && !overlaps(layout.bar, layout.scale)
      && !overlaps(layout.scale, layout.gear));
}

async function runDesktop(page, url) {
  // The throwaway profile makes this the browser's real first visit.
  await loadApp(page, url, DESKTOP);
  const userSlots = `[...document.querySelectorAll('.hud__preset-select option')]
    .filter((option) => option.value.startsWith('user:') && !option.disabled)
    .map((option) => option.textContent)`;
  const firstVisit = await page.evaluate(userSlots);
  check('first visit: the 11 starter presets fill U01 to U11',
    firstVisit.length === 11 && firstVisit[0].startsWith('U01: Ball Rhythm')
      && firstVisit[10].startsWith('U11: Playing with Synchronized Fish'),
    JSON.stringify(firstVisit.slice(0, 2)));
  check('first visit: the starter flag is stored',
    (await page.evaluate(`localStorage.getItem('dotping.starterPresets.v1')`)) === '1');
  const factoryCount = await page.evaluate(
    `document.querySelectorAll('.hud__preset-select option[value^="factory:"]').length`,
  );
  check('first visit: the factory list has 43 presets', factoryCount === 43, `${factoryCount}`);
  // Spec `Proposed Factory Preset Genres`: one drop-down group per genre, in
  // the front bar and in Settings alike.
  const genreGroups = await page.evaluate(`[...document.querySelectorAll('.hud__preset-select, .front-preset-bar__select')].map((select) =>
    [...select.querySelectorAll('optgroup')].filter((group) => group.querySelector('option[value^="factory:"]'))
      .map((group) => group.label + ':' + group.querySelectorAll('option').length).join(' '))`);
  const expectedGenres = 'Basics:5 Watch:7 Synth:4 Instruments:4 Toys:8 Creatures:8 Art:1 AI-made:6';
  check('first visit: the factory presets are grouped by genre',
    genreGroups.length === 2 && genreGroups.every((groups) => groups === expectedGenres), JSON.stringify(genreGroups));
  // Second visit: the saved list is read, nothing more goes in.
  await loadApp(page, url, DESKTOP);
  check('second visit: still the same 11 user presets',
    JSON.stringify(await page.evaluate(userSlots)) === JSON.stringify(firstVisit));
  // Deleted by the player: the flag keeps the starters from coming back.
  await page.evaluate(`localStorage.setItem('dotping.userPresets.v2', JSON.stringify(Array(60).fill(null)))`);
  await loadApp(page, url, DESKTOP);
  check('after deleting them all: the starters do not come back',
    (await page.evaluate(userSlots)).length === 0);

  check('desktop: page title', (await page.evaluate('document.title')).length > 0);
  const layout = await page.evaluate(LAYOUT_PROBE);
  check('desktop: canvas present', Boolean(layout.canvas && layout.canvas.width > 0 && layout.canvas.height > 0),
    layout.canvas ? `${layout.canvas.width}x${layout.canvas.height}` : 'missing');
  checkLayout('desktop', layout);

  const shot = await page.send('Page.captureScreenshot', { format: 'png' });
  const foreground = countForegroundPixels(decodePng(Buffer.from(shot.data, 'base64')));
  check('desktop: canvas is not blank', foreground.count > 200,
    `${foreground.count} of ${foreground.total} pixels differ from the background`);

  const openState = `document.getElementById('settings-panel')?.classList.contains('hud--open') ?? null`;
  check('desktop: Settings starts closed', (await page.evaluate(openState)) === false);
  await click(page, '.settings-button');
  check('desktop: gear opens Settings', (await page.evaluate(openState)) === true);
  const desktopLimit = await page.evaluate(PANEL_MAX_HEIGHT);
  check('desktop: Settings may use 40% of the screen height', desktopLimit === DESKTOP.height * 0.4, `${desktopLimit}px`);
  await click(page, '.hud__close');
  check('desktop: close button closes Settings', (await page.evaluate(openState)) === false);

  const presetState = `({
    bar: document.querySelector('.front-preset-bar__select')?.value ?? null,
    settings: document.querySelector('.hud__preset-select')?.value ?? null,
  })`;
  const before = await page.evaluate(presetState);
  await click(page, '.front-preset-bar__step[aria-label="Next preset"]');
  const after = await page.evaluate(presetState);
  check('desktop: next preset applies a factory preset',
    after.bar !== before.bar && String(after.bar).startsWith('factory:'), `${before.bar} -> ${after.bar}`);
  check('desktop: Settings preset select follows the bar', after.settings === after.bar, `${after.settings}`);

  // Functional check of the name formation path; the button sits in a card
  // that may be hidden by the active tab, so it is clicked from script.
  const nameStatus = await page.evaluate(`(() => {
    const button = document.querySelector('button[aria-label="Arrange particles into the current preset name"]');
    if (!button) return 'missing';
    button.click();
    return document.querySelector('.hud__preset-status')?.textContent ?? '';
  })()`);
  check('desktop: Name forms the preset name', nameStatus === 'Name formed', nameStatus);

  await page.send('Emulation.setDeviceMetricsOverride', PHONE);
  await sleep(600);
  const resized = await page.evaluate(LAYOUT_PROBE);
  check('resize to phone width: canvas follows', Boolean(resized.canvas?.css && Math.abs(resized.canvas.css.width - PHONE.width) <= 1),
    resized.canvas?.css ? `css width ${Math.round(resized.canvas.css.width)}` : 'no canvas');
  check('resize to phone width: scale label updates', resized.scaleText !== layout.scaleText,
    `${layout.scaleText} -> ${resized.scaleText}`);
}

async function runPhone(page, url) {
  await loadApp(page, url, PHONE);
  const layout = await page.evaluate(LAYOUT_PROBE);
  checkLayout('phone 360px', layout);

  await click(page, '.settings-button');
  const panel = await page.evaluate(`(() => {
    const r = document.getElementById('settings-panel')?.getBoundingClientRect();
    return r ? { left: r.left, right: r.right, open: document.getElementById('settings-panel').classList.contains('hud--open') } : null;
  })()`);
  check('phone 360px: Settings opens inside the screen',
    Boolean(panel?.open && panel.left >= -1 && panel.right <= PHONE.width + 1),
    panel ? `left ${Math.round(panel.left)}, right ${Math.round(panel.right)}` : 'missing');
  const scroll = await page.evaluate('document.documentElement.scrollWidth');
  check('phone 360px: no horizontal scroll with Settings open', scroll <= PHONE.width, `scrollWidth ${scroll}`);
  const phoneLimit = await page.evaluate(PANEL_MAX_HEIGHT);
  check('phone 360px: Settings may use half the screen height', phoneLimit === PHONE.height / 2, `${phoneLimit}px`);
}

// Evaluates to the state of the Ball card's main rows and Details groups.
const BALL_CARD_PROBE = `(() => {
  const card = document.querySelector('.hud__group--ball');
  const section = card.querySelector('[data-section="ball.details"]');
  const visible = (element) => element.getClientRects().length > 0;
  // The Crawler group (shown only for Crawler) comes first; not counted.
  const groups = [...section.querySelectorAll('.hud__subgroup')].filter((group) => !group.closest('.hud__crawler'));
  const rows = (group) => [...group.querySelector('.hud__subgroup-body').children]
    .filter(visible).map((row) => row.querySelector('label, span')?.textContent ?? row.textContent);
  const effectRow = card.querySelector(':scope > .hud__effect-toggles');
  const tops = [...effectRow.children].map((toggle) => Math.round(toggle.getBoundingClientRect().top));
  return {
    open: section.open,
    // The Skin line holds the Skin row and the colours beside it.
    mainLabels: [...card.children].map((child) => child.classList.contains('hud__skin-main') ? child.firstElementChild : child)
      .filter((child) => child.classList.contains('hud__control'))
      .map((child) => child.querySelector('label, span')?.textContent),
    effectLabels: [...effectRow.children].map((toggle) => toggle.textContent),
    effectRowOneLine: new Set(tops).size === 1,
    headings: groups.map((group) => group.querySelector('.hud__subgroup-title').textContent),
    motionRows: rows(groups[0]),
    colorRows: rows(groups[2]),
    shapeRows: rows(groups[3]),
    raysRows: rows(groups[4]),
    mainRaysChecked: effectRow.children[0].querySelector('input').checked,
    headingRaysChecked: groups[4].querySelector('.hud__subgroup-title input').checked,
  };
})()`;

const BALL_FX_TOGGLE = {
  main: `document.querySelector('.hud__group--ball > .hud__effect-toggles input')`,
  heading: `[...document.querySelectorAll('[data-section="ball.details"] .hud__subgroup')].filter((group) => !group.closest('.hud__crawler'))[4].querySelector('.hud__subgroup-title input')`,
};

async function runSettingsCards(page, url) {
  await loadApp(page, url, DESKTOP);
  await click(page, '.settings-button');

  const tabs = await page.evaluate(`(() => {
    const panel = document.getElementById('settings-panel');
    return {
      ids: [...panel.querySelectorAll('.hud__tab')].map((tab) => tab.dataset.tab),
      selected: panel.querySelector('.hud__tab[aria-selected="true"]')?.dataset.tab,
      visibleCards: [...panel.querySelectorAll(':scope > .hud__group, :scope > .hud__preset')]
        .filter((element) => element.getClientRects().length > 0).length,
      sideScroll: panel.scrollWidth > panel.clientWidth,
    };
  })()`);
  check('Settings tabs: no All tab, Snap after My, Spin after Ball',
    !tabs.ids.includes('all') && tabs.ids.length === 10 && tabs.ids[1] === 'snap'
      && tabs.ids[tabs.ids.indexOf('ball') + 1] === 'spin', tabs.ids.join());
  check('Settings tabs: a new browser opens My, one card, no sideways scroll',
    tabs.selected === 'my' && tabs.visibleCards === 1 && !tabs.sideScroll, JSON.stringify(tabs));

  await click(page, '.hud__tab[data-tab="ball"]');
  let card = await page.evaluate(BALL_CARD_PROBE);
  check('Ball card: Details starts closed', card.open === false);
  check('Ball card: main rows are Shape, Skin, Size, Weight, Color (the Particles card\'s order)',
    card.mainLabels.join() === 'Shape,Skin,Size,Weight,Color', card.mainLabels.join());
  check('Ball card: effect toggles share one row',
    card.effectLabels.join() === 'Rays,Trail,Afterglow' && card.effectRowOneLine, card.effectLabels.join());

  await page.evaluate(`document.querySelector('[data-section="ball.details"]').open = true`);
  await sleep(100);
  card = await page.evaluate(BALL_CARD_PROBE);
  check('Ball card: Details headings: Motion, Weave, Color, then the shape and effects',
    card.headings.join() === 'Motion,Weave,Color,Shape,Rays,Trail,Afterglow', card.headings.join());
  check('Ball card: Motion holds Ball mode and Damping; Color holds Rim and Opacity',
    card.motionRows.join() === 'Ball mode,Damping' && card.colorRows.join() === 'Rim,Opacity',
    JSON.stringify({ motion: card.motionRows, color: card.colorRows }));
  // `Weave` folds like the effect groups: its toggle heads the group and
  // its rows show only while it is on.
  const weaveProbe = `(() => {
    const group = [...document.querySelectorAll('[data-section="ball.details"] .hud__subgroup')].filter((group) => !group.closest('.hud__crawler'))[1];
    const rows = [...group.querySelector('.hud__subgroup-body').children];
    const row = (name) => rows.find((item) => item.textContent.trim().startsWith(name));
    const input = (name) => row(name).querySelector('input');
    return {
      weave: group.querySelector('.hud__subgroup-title input').checked,
      shown: rows.filter((item) => item.getClientRects().length > 0)
        .map((item) => item.textContent.trim().match(/^[A-Za-z]+/)?.[0]),
      walls: input('Walls').checked,
      agility: input('Agility').value,
      sight: input('Sight').value,
    };
  })()`;
  let weave = await page.evaluate(weaveProbe);
  check('Ball card: Weave is off by default and hides Agility, Sight and Walls',
    !weave.weave && weave.shown.length === 0 && weave.walls
      && weave.agility === '50' && weave.sight === '50', JSON.stringify(weave));
  const weaveToggle = `[...document.querySelectorAll('[data-section="ball.details"] .hud__subgroup')].filter((group) => !group.closest('.hud__crawler'))[1]
    .querySelector('.hud__subgroup-title input').click()`;
  await page.evaluate(weaveToggle);
  weave = await page.evaluate(weaveProbe);
  check('Ball card: turning Weave on shows Agility, Sight and Walls',
    weave.weave && weave.shown.join() === 'Agility,Sight,Walls', JSON.stringify(weave));
  await page.evaluate(weaveToggle);
  check('Ball card: Circle shows Turn', card.shapeRows.join() === 'Turn', card.shapeRows.join());
  const shapeTurn = await page.evaluate(`(() => {
    const select = [...document.querySelectorAll('[data-section="ball.details"] .hud__subgroup')].filter((group) => !group.closest('.hud__crawler'))[3]
      .querySelector('.hud__subgroup-body select');
    return { value: select.value, disabled: select.disabled, options: [...select.options].map((o) => o.value).join() };
  })()`);
  check('Ball card: Circle Turn is a choice of Off, Motion and Spin, Motion by default, enabled',
    shapeTurn.value === 'motion' && !shapeTurn.disabled && shapeTurn.options === 'off,motion,spin',
    JSON.stringify(shapeTurn));
  check('Ball card: an effect that is off hides its rows', card.raysRows.length === 0, card.raysRows.join());

  await page.evaluate(`${BALL_FX_TOGGLE.main}.click()`);
  card = await page.evaluate(BALL_CARD_PROBE);
  check('Ball card: main toggle updates the Details heading and shows its rows',
    card.headingRaysChecked === true && card.raysRows.join() === 'Turn,Curve', card.raysRows.join());

  await page.evaluate(`${BALL_FX_TOGGLE.heading}.click()`);
  card = await page.evaluate(BALL_CARD_PROBE);
  check('Ball card: Details heading updates the main toggle and hides its rows',
    card.mainRaysChecked === false && card.raysRows.length === 0);

  await page.evaluate(`(() => {
    const select = [...document.querySelectorAll('.hud__group--ball > .hud__control--select')]
      .find((row) => row.textContent.startsWith('Shape')).querySelector('select');
    select.value = 'sparkle';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  card = await page.evaluate(BALL_CARD_PROBE);
  check('Ball card: Sparkle shows Turn and Curve',
    card.shapeRows.join() === 'Turn,Curve', card.shapeRows.join());

  // `Skin` (spec `Proposed: tidy the Ball card, and a Skin choice`): Plain
  // and the marbles; on another shape than Circle the row says so.
  const skinRow = `[...document.querySelectorAll('.hud__group--ball > .hud__skin-main > .hud__control--select')]
    .find((row) => row.textContent.startsWith('Skin'))`;
  const setSelect = (row, value) => `(() => {
    const select = ${row}.querySelector('select');
    select.value = '${value}';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`;
  const skinProbe = `(() => {
    const row = ${skinRow};
    const select = row.querySelector('select');
    return {
      label: row.querySelector('span').textContent,
      value: select.value,
      options: [...select.options].map((o) => o.textContent).join(),
    };
  })()`;
  let skin = await page.evaluate(skinProbe);
  check('Ball card: Skin offers Plain, Glass, the marbles and the recipe skins, Plain by default, no note',
    skin.value === 'off' && skin.label === 'Skin'
      && skin.options === "Plain,Glass,Swirl,Cat's eye,Onionskin,Granite,Marble stone,Pebble,Fur,Strobe",
    JSON.stringify(skin));
  await page.evaluate(setSelect(skinRow, 'swirl'));
  await sleep(200);
  skin = await page.evaluate(skinProbe);
  check('Ball card: a skin on Sparkle says circle only',
    skin.value === 'swirl' && skin.label === 'Skin · circle only', skin.label);
  const shapeRow = `[...document.querySelectorAll('.hud__group--ball > .hud__control--select')]
    .find((row) => row.textContent.startsWith('Shape'))`;
  await page.evaluate(setSelect(shapeRow, 'circle'));
  await sleep(300);
  skin = await page.evaluate(skinProbe);
  check('Ball card: Swirl on Circle: no note', skin.label === 'Skin', skin.label);
  // A recipe skin: own colours only; Gloss greyed with a note on Pebble.
  const subLines = `(() => {
    const color = document.querySelector('.hud__group--ball > .hud__skin-main > .hud__control--select + .hud__control--select select');
    const gloss = document.querySelector('.hud__group--ball > .hud__skin-sub .hud__toggle');
    return {
      color: color?.value, colorDisabled: color?.disabled,
      gloss: gloss?.textContent, glossDisabled: gloss?.querySelector('input').disabled,
    };
  })()`;
  await page.evaluate(setSelect(skinRow, 'granite'));
  await sleep(1500);
  let lines = await page.evaluate(subLines);
  check('Ball card: Granite: own colours, greyed; Gloss free',
    lines.color === 'own' && lines.colorDisabled && lines.gloss === 'Gloss' && !lines.glossDisabled, JSON.stringify(lines));
  await page.evaluate(setSelect(skinRow, 'pebble'));
  await sleep(1500);
  lines = await page.evaluate(subLines);
  check('Ball card: Pebble: Gloss greyed with a note',
    lines.gloss === 'Gloss · no gloss' && lines.glossDisabled, JSON.stringify(lines));
  await page.evaluate(setSelect(skinRow, 'off'));
  await page.evaluate(setSelect(shapeRow, 'sparkle'));

  // A picked row stays in My Panel, disabled, while its effect is off.
  await page.evaluate(`${BALL_FX_TOGGLE.main}.click()`);
  await page.evaluate(`document.querySelector('.hud__pick[aria-label="Add Ball rays turn to My Panel"]').click()`);
  await page.evaluate(`${BALL_FX_TOGGLE.main}.click()`);
  await click(page, '.hud__tab[data-tab="my"]');
  const picked = await page.evaluate(`(() => {
    const row = [...document.querySelectorAll('.hud__my-items .hud__toggle')]
      .find((item) => item.textContent.includes('Ball rays turn'));
    return row ? { visible: row.getClientRects().length > 0, disabled: row.querySelector('input').disabled } : null;
  })()`);
  check('My Panel: a picked detail stays visible and disabled while its effect is off',
    Boolean(picked?.visible && picked.disabled), JSON.stringify(picked));
  await click(page, '.hud__tab[data-tab="ball"]');

  await loadApp(page, url, DESKTOP);
  await click(page, '.settings-button');
  card = await page.evaluate(BALL_CARD_PROBE);
  check('Ball card: Details open state survives a reload', card.open === true);

  // A browser that last used the removed All tab opens My.
  await page.evaluate(`localStorage.setItem('dotping.settingsTab.v1', 'all')`);
  await loadApp(page, url, DESKTOP);
  const reopened = await page.evaluate(`document.querySelector('.hud__tab[aria-selected="true"]')?.dataset.tab`);
  check('Settings tabs: a saved All tab opens My', reopened === 'my', `${reopened}`);

  await page.evaluate(`[
    'dotping.settingsSections.v1',
    'dotping.settingsTab.v1',
    'dotping.myPanel.v1',
  ].forEach((key) => localStorage.removeItem(key))`);
}

// Every value in a card's Details, as the rows show them. Effects are switched
// on first, because a row is hidden while its effect is off.
const DETAILS_READ = `(() => {
  const values = {};
  for (const card of ['ball', 'particles']) {
    const inputs = document.querySelectorAll(
      '.hud__group--' + card + ' > .hud__control select, .hud__group--' + card + ' > .hud__effect-toggles input, '
        + '[data-section="' + card + '.details"] input, [data-section="' + card + '.details"] select',
    );
    inputs.forEach((input, index) => {
      values[card + index] = input.type === 'checkbox' ? input.checked : input.value;
    });
  }
  return values;
})()`;

// Sets every Details value away from its default: on/off rows flip, sliders move
// to a quarter of their range, and selects take their last option.
const DETAILS_CHANGE = `(() => {
  const fire = (input) => {
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  for (const card of ['ball', 'particles']) {
    const shape = [...document.querySelectorAll('.hud__group--' + card + ' > .hud__control--select')]
      .find((row) => row.textContent.startsWith('Shape')).querySelector('select');
    shape.value = 'sparkle';
    fire(shape);
    document.querySelectorAll('.hud__group--' + card + ' > .hud__effect-toggles input').forEach((input) => {
      if (!input.checked) input.click();
    });
    document.querySelectorAll('[data-section="' + card + '.details"] .hud__subgroup-body input, '
      + '[data-section="' + card + '.details"] .hud__subgroup-body select').forEach((input) => {
      if (input.type === 'checkbox') {
        input.click();
      } else if (input.tagName === 'SELECT') {
        input.selectedIndex = input.options.length - 1;
        fire(input);
      } else {
        const min = Number(input.min);
        input.value = String(min + (Number(input.max) - min) * 0.25);
        fire(input);
      }
    });
  }
})()`;

// Scenario reset: a browser with no presets that was already offered the
// starter presets, so they do not fill the user slots the checks use.
const CLEAR_STORAGE = "localStorage.clear(); localStorage.setItem('dotping.starterPresets.v1', '1')";

const selectPreset = (value) => `(() => {
  const select = document.querySelector('.hud__preset-select');
  select.value = ${JSON.stringify(value)};
  select.dispatchEvent(new Event('change', { bubbles: true }));
})()`;

const PRESET_STATUS = `document.querySelector('.hud__preset-status').textContent`;

function sameValues(a, b) {
  return Object.keys(a).length > 0 && JSON.stringify(a) === JSON.stringify(b);
}

async function runWorkProtection(page, url) {
  await page.evaluate(`${CLEAR_STORAGE}`);
  await loadApp(page, url, DESKTOP);
  await click(page, '.settings-button');

  const defaults = await page.evaluate(DETAILS_READ);
  await page.evaluate(DETAILS_CHANGE);
  const tuned = await page.evaluate(DETAILS_READ);
  check('Details: every card value can be set away from the start', !sameValues(defaults, tuned),
    `${Object.keys(tuned).length} values`);

  // Unsaved tuning survives a reload.
  await sleep(800);
  await loadApp(page, url, DESKTOP);
  check('working state: unsaved Details survive a reload', sameValues(tuned, await page.evaluate(DETAILS_READ)));
  check('working state: a restored custom tuning says Restored',
    (await page.evaluate(PRESET_STATUS)) === 'Restored', await page.evaluate(PRESET_STATUS));

  // Save, then apply another preset and come back.
  await page.evaluate(`(() => {
    const slot = document.querySelector('.hud__preset-save-select');
    slot.value = '0';
    slot.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('.hud__preset-save').click();
  })()`);
  await page.evaluate(selectPreset('factory:factory-1'));
  await sleep(100);
  check('Details: applying a factory preset leaves the saved values',
    !sameValues(tuned, await page.evaluate(DETAILS_READ)));
  await page.evaluate(selectPreset('user:0'));
  await sleep(100);
  check('Details: Save and apply restore every value', sameValues(tuned, await page.evaluate(DETAILS_READ)));

  // Export file read back through Import, into a browser with no presets.
  const exported = await page.evaluate(`localStorage.getItem('dotping.userPresets.v2')`);

  // Save row: Delete left and Save right on one row, above the Start block;
  // Delete asks first, and only an OK removes the slot.
  const saveRow = await page.evaluate(`(() => {
    document.querySelector('.hud__tab[data-tab="preset"]')?.click();
    const box = (s) => document.querySelector(s).getBoundingClientRect();
    const save = box('.hud__preset-save');
    const del = box('.hud__preset-delete');
    const start = box('.hud__preset-start');
    return { sameRow: Math.abs(save.top - del.top) < 1, saveRight: save.left > del.right, aboveStart: save.bottom <= start.top };
  })()`);
  check('preset: Delete and Save share a row, Save on the right, above Start',
    saveRow.sameRow && saveRow.saveRight && saveRow.aboveStart, JSON.stringify(saveRow));
  const deleteWith = (answer) => page.evaluate(`(() => {
    let asked = '';
    window.confirm = (text) => { asked = text; return ${answer}; };
    const slot = document.querySelector('.hud__preset-save-select');
    slot.value = '0';
    slot.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector('.hud__preset-delete').click();
    const stored = JSON.parse(localStorage.getItem('dotping.userPresets.v2') || '[]');
    return { asked, kept: Boolean(stored[0]), status: document.querySelector('.hud__preset-status').textContent };
  })()`);
  const cancelled = await deleteWith(false);
  check('preset: Delete asks first, and Cancel keeps the slot',
    cancelled.asked.startsWith('Delete User 1') && cancelled.kept, JSON.stringify(cancelled));
  const deleted = await deleteWith(true);
  check('preset: Delete with OK removes the slot', !deleted.kept, JSON.stringify(deleted));

  await sleep(800);
  await page.evaluate(`${CLEAR_STORAGE}`);
  await loadApp(page, url, DESKTOP);
  const importFile = JSON.stringify({ kind: 'dotping-presets', presets: JSON.parse(exported).filter(Boolean) });
  await importThroughInput(page, importFile);
  await page.evaluate(`document.querySelector('.import-review__confirm').click()`);
  await sleep(100);
  const imported = await page.evaluate(PRESET_STATUS);
  check('Details: the exported file imports', imported === 'Added 1 · Overwrote 0 · Skipped 0', imported);
  await page.evaluate(selectPreset('user:0'));
  await sleep(100);
  check('Details: Export and Import restore every value', sameValues(tuned, await page.evaluate(DETAILS_READ)));

  // A restored preset keeps its Applied or Modified state.
  await sleep(800);
  await loadApp(page, url, DESKTOP);
  check('working state: an unchanged preset comes back Applied',
    (await page.evaluate(PRESET_STATUS)) === 'Applied'
      && (await page.evaluate(`document.querySelector('.hud__preset-select').value`)) === 'user:0',
    await page.evaluate(PRESET_STATUS));

  // A start that died during restore: the next one skips it and keeps the state.
  // The marker goes in on the new page, because closing a page normally clears it.
  const stored = await page.evaluate(`localStorage.getItem('dotping.workingState.v1')`);
  const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.setItem('dotping.workingState.booting.v1', '1');`,
  });
  await loadApp(page, url, DESKTOP);
  await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  const afterSkip = await page.evaluate(`({
    value: document.querySelector('.hud__preset-select').value,
    stored: localStorage.getItem('dotping.workingState.v1'),
  })`);
  check('working state: a marker left by a dead start skips the restore once',
    afterSkip.value === 'custom' && afterSkip.stored === stored, afterSkip.value);

  // Diagnostic URLs ignore and keep the stored state.
  await loadApp(page, `${url}?fx=star`, DESKTOP);
  const diagnostic = await page.evaluate(`({
    value: document.querySelector('.hud__preset-select').value,
    backup: document.querySelector('.hud__preset-backup-text').textContent,
    stored: localStorage.getItem('dotping.workingState.v1'),
  })`);
  check('working state: ?fx= neither restores nor saves',
    diagnostic.value === 'custom' && diagnostic.stored === stored, diagnostic.value);
  check('Auto Backup: inactive on a diagnostic URL',
    diagnostic.backup === 'Auto Backup: not available here', diagnostic.backup);

  await page.evaluate(`${CLEAR_STORAGE}`);
}

const MY_PANEL_ROWS = `[...document.querySelectorAll('.hud__my-items .hud__pick')]
  .map((pick) => pick.dataset.label)`;
const OWN_MY_PANEL = `localStorage.getItem('dotping.myPanel.v1')`;
const SAVED_PRESET_ROWS = `JSON.parse(localStorage.getItem('dotping.userPresets.v2'))[0].settings.myPanelItems`;

const FACTORY_WITHOUT_ROWS = 'factory:factory-14';

// A preset's rows against the browser's own list, driven through the real UI.
async function runPresetMyPanel(page, url) {
  for (const [label, viewport] of [['1280px', DESKTOP], ['360px', PHONE]]) {
    const own = JSON.stringify({ items: ['mode.random'] });
    await page.evaluate(`(() => {
      ${CLEAR_STORAGE};
      localStorage.setItem('dotping.myPanel.v1', ${JSON.stringify(own)});
      localStorage.setItem('dotping.userPresets.v1', ${JSON.stringify(JSON.stringify([{
        name: 'Rows',
        settings: { pinnedGroup: 'my', myPanelItems: ['mode.flash', 'removed.control', 'audio.sound'] },
      }]))});
    })()`);
    await loadApp(page, url, viewport);
    const rows = () => page.evaluate(MY_PANEL_ROWS);
    const removeRow = (name) => page.evaluate(
      `document.querySelector('.hud__my-items .hud__pick[data-label=${JSON.stringify(name)}]').click()`,
    );
    const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);
    const showRows = async (name, expected) => {
      const actual = await rows();
      check(`preset My Panel ${label}: ${name}`, same(actual, expected), actual.join());
    };

    await showRows('the browser list shows before any preset', ['Random']);

    await page.evaluate(selectPreset('user:0'));
    await sleep(100);
    await showRows('applying shows the preset rows without a removed control', ['Flash', 'Sound']);
    const front = await page.evaluate(`(() => {
      const host = document.querySelector('.pinned-settings');
      return {
        rows: [...host.querySelectorAll('.hud__my-items .hud__pick')].map((pick) => pick.dataset.label),
        hidden: host.hidden,
        defaultShown: [...host.querySelectorAll('.hud__my-default')].some((button) => !button.hidden),
        pageScroll: document.documentElement.scrollWidth,
      };
    })()`);
    check(`preset My Panel ${label}: a preset pinning My Panel shows its rows in front`,
      !front.hidden && same(front.rows, ['Flash', 'Sound']) && front.pageScroll <= viewport.width,
      JSON.stringify(front));
    check(`preset My Panel ${label}: the pinned My Panel has no Default button`, !front.defaultShown);
    check(`preset My Panel ${label}: Default is hidden while My Panel has rows`,
      await page.evaluate(`document.querySelector('.hud__my-default').hidden`));
    check(`preset My Panel ${label}: applying leaves the browser list`,
      (await page.evaluate(OWN_MY_PANEL)) === own);

    await removeRow('Sound');
    await sleep(100);
    await showRows('removing changes the shown rows', ['Flash']);
    check(`preset My Panel ${label}: a row change shows Modified and leaves the browser list`,
      (await page.evaluate(PRESET_STATUS)) === 'Modified' && (await page.evaluate(OWN_MY_PANEL)) === own,
      await page.evaluate(PRESET_STATUS));

    await sleep(800);
    await loadApp(page, url, viewport);
    await showRows('a reload keeps the changed rows', ['Flash']);
    check(`preset My Panel ${label}: a reload keeps Modified`,
      (await page.evaluate(PRESET_STATUS)) === 'Modified', await page.evaluate(PRESET_STATUS));

    await page.evaluate(selectPreset('user:0'));
    await sleep(100);
    await showRows('applying again discards the change', ['Flash', 'Sound']);
    check(`preset My Panel ${label}: applying again shows Applied`,
      (await page.evaluate(PRESET_STATUS)) === 'Applied', await page.evaluate(PRESET_STATUS));

    await removeRow('Flash');
    await page.evaluate(`(() => {
      const slot = document.querySelector('.hud__preset-save-select');
      slot.value = '0';
      slot.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('.hud__preset-save').click();
    })()`);
    await sleep(100);
    const saved = await page.evaluate(SAVED_PRESET_ROWS);
    check(`preset My Panel ${label}: saving stores the shown rows`, same(saved, ['audio.sound']), `${saved}`);

    // F14 (Jelly Synth) carries no My Panel rows of its own.
    await page.evaluate(selectPreset(FACTORY_WITHOUT_ROWS));
    await sleep(100);
    await showRows('a preset without rows shows the browser list', ['Random']);
    await page.evaluate(selectPreset('user:0'));
    await sleep(100);
    await showRows('applying the saved preset shows the saved rows', ['Sound']);

    await page.evaluate(selectPreset(FACTORY_WITHOUT_ROWS));
    await sleep(100);
    await removeRow('Random');
    await sleep(100);
    check(`preset My Panel ${label}: without preset rows, a pick changes the browser list and stays Applied`,
      (await page.evaluate(OWN_MY_PANEL)) === JSON.stringify({ items: [] })
        && (await page.evaluate(PRESET_STATUS)) === 'Applied',
      await page.evaluate(PRESET_STATUS));

    // An empty panel offers Default, which fills it with the standard rows.
    check(`preset My Panel ${label}: Default shows when My Panel is empty`,
      !(await page.evaluate(`document.querySelector('.hud__my-default').hidden`)));
    await page.evaluate(`document.querySelector('.hud__my-default').click()`);
    await sleep(100);
    const filled = JSON.parse(await page.evaluate(OWN_MY_PANEL)).items;
    check(`preset My Panel ${label}: Default fills the standard rows, without Sound`,
      same(filled, ['mode.random', 'mode.flash', 'mode.gravityStrength',
        'audio.particle.pitch', 'audio.particle.spread', 'audio.particle.length'])
        && (await page.evaluate(`document.querySelector('.hud__my-default').hidden`)),
      filled.join());

    // Choosing a preset from the Preset row in My Panel, which that choice may rebuild.
    await sleep(800);
    await page.evaluate(`(() => {
      ${CLEAR_STORAGE};
      localStorage.setItem('dotping.myPanel.v1', ${JSON.stringify(JSON.stringify({ items: ['preset.select'] }))});
      localStorage.setItem('dotping.userPresets.v1', ${JSON.stringify(JSON.stringify([
        { name: 'Same rows', settings: { myPanelItems: ['preset.select'] } },
        { name: 'More rows', settings: { myPanelItems: ['preset.select', 'mode.flash'] } },
      ]))});
    })()`);
    await loadApp(page, url, viewport);
    const chooseInMyPanel = (value) => page.evaluate(`(() => {
      window.__myPanelSelect = document.querySelector('.hud__my-items select');
      window.__myPanelSelect.value = ${JSON.stringify(value)};
      window.__myPanelSelect.dispatchEvent(new Event('change', { bubbles: true }));
      const select = document.querySelector('.hud__my-items select');
      return { kept: select === window.__myPanelSelect, value: select.value };
    })()`);
    const kept = await chooseInMyPanel('user:0');
    check(`preset My Panel ${label}: the same rows keep the Preset row in My Panel`,
      kept.kept && kept.value === 'user:0', JSON.stringify(kept));
    const rebuilt = await chooseInMyPanel('user:1');
    await showRows('other rows rebuild My Panel from its Preset row', ['Preset', 'Flash']);
    check(`preset My Panel ${label}: the rebuilt Preset row shows the chosen preset`,
      !rebuilt.kept && rebuilt.value === 'user:1', JSON.stringify(rebuilt));
    await sleep(800);
  }
  await page.evaluate(`${CLEAR_STORAGE}`);
}

// Snap panel slots 1-4, Rec and Del (spec: `Snap Panel`).
const SNAPSHOT_BAR = `(() => {
  const read = (host) => {
    const bar = host?.querySelector('.hud__snapshots');
    if (!bar) return null;
    return {
      hidden: bar.hidden || bar.closest('[hidden]') !== null,
      slots: [...bar.querySelectorAll('.hud__snapshot')].map((button) => ({
        filled: !button.classList.contains('is-empty'),
        lit: button.getAttribute('aria-pressed') === 'true',
        disabled: button.disabled,
      })),
      recShown: !bar.querySelector('.hud__snapshot-rec').hidden,
      delShown: !bar.querySelector('.hud__snapshot-del').hidden,
      deleting: bar.querySelector('.hud__snapshot-del').getAttribute('aria-pressed') === 'true',
      recording: bar.querySelector('.hud__snapshot-rec').getAttribute('aria-pressed') === 'true',
    };
  };
  return {
    pinned: read(document.querySelector('.pinned-settings .hud__group--snap')),
    panel: read(document.querySelector('.hud__group--snap')),
    myPanelSlots: document.querySelectorAll('.hud__group--my .hud__snapshot').length,
    snapTab: [...document.querySelectorAll('.hud__tab')].map((tab) => tab.dataset.tab).join(),
    front: [...document.querySelectorAll('.pinned-settings > .hud__group')]
      .map((group) => (group.classList.contains('hud__group--snap') ? 'snap' : group.classList.contains('hud__group--my') ? 'my' : 'card')),
    pageScroll: document.documentElement.scrollWidth,
  };
})()`;
const SNAPSHOT_SLIDER = `document.querySelector('.hud__group--my .hud__my-items input[type="range"]')`;
const pressSnapshot = (index) => `document.querySelectorAll('.hud__group--snap .hud__snapshot')[${index}].click()`;
const PRESS_REC = `document.querySelector('.hud__group--snap .hud__snapshot-rec').click()`;
const PRESS_DEL = `document.querySelector('.hud__group--snap .hud__snapshot-del').click()`;
const setSnapshotSlider = (value) => `(() => {
  const input = ${SNAPSHOT_SLIDER};
  input.value = ${JSON.stringify(String(value))};
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return input.value;
})()`;

async function runMyPanelSnapshots(page, url) {
  for (const [label, viewport] of [['1280px', DESKTOP], ['360px', PHONE]]) {
    await page.evaluate(`(() => {
      ${CLEAR_STORAGE};
      localStorage.setItem('dotping.userPresets.v1', ${JSON.stringify(JSON.stringify([{
        name: 'Snaps',
        settings: { pinnedGroup: null, myPanelItems: ['mode.gravityStrength'] },
      }]))});
    })()`);
    await loadApp(page, url, viewport);
    const bar = () => page.evaluate(SNAPSHOT_BAR);
    const pattern = (state, key) => state.panel.slots.map((slot) => (slot[key] ? 1 : 0)).join('');

    await page.evaluate(selectPreset('user:0'));
    await sleep(100);
    let state = await bar();
    check(`snapshots ${label}: Snap has its own tab after My, and My Panel has no slots`,
      state.snapTab.startsWith('my,snap,') && state.myPanelSlots === 0, `${state.snapTab} ${state.myPanelSlots}`);
    check(`snapshots ${label}: a preset without snapshots shows 4 empty, disabled slots and Rec`,
      state.panel.slots.length === 4 && pattern(state, 'filled') === '0000'
        && pattern(state, 'disabled') === '1111' && state.panel.recShown,
      JSON.stringify(state.panel));

    const first = await page.evaluate(`${SNAPSHOT_SLIDER}.value`);
    await page.evaluate(PRESS_REC);
    state = await bar();
    check(`snapshots ${label}: Rec arms every slot`,
      state.panel.recording && pattern(state, 'disabled') === '0000', JSON.stringify(state.panel));
    await page.evaluate(pressSnapshot(0));
    await sleep(100);
    state = await bar();
    check(`snapshots ${label}: recording fills and lights slot 1, turns Rec off and shows Modified`,
      pattern(state, 'filled') === '1000' && pattern(state, 'lit') === '1000' && !state.panel.recording
        && (await page.evaluate(PRESET_STATUS)) === 'Modified',
      `${JSON.stringify(state.panel)} ${await page.evaluate(PRESET_STATUS)}`);

    const second = await page.evaluate(setSnapshotSlider(Number(first) + 20));
    state = await bar();
    check(`snapshots ${label}: a hand change lights the slot off`, pattern(state, 'lit') === '0000',
      JSON.stringify(state.panel));
    await page.evaluate(PRESS_REC);
    await page.evaluate(pressSnapshot(1));
    await sleep(100);

    await page.evaluate(pressSnapshot(0));
    await sleep(100);
    state = await bar();
    const back = await page.evaluate(`${SNAPSHOT_SLIDER}.value`);
    check(`snapshots ${label}: pressing slot 1 brings its values back and lights it`,
      back === first && back !== second && pattern(state, 'lit') === '1000' && pattern(state, 'filled') === '1100',
      `${first} -> ${second} -> ${back}`);
    check(`snapshots ${label}: switching does not replay the start`,
      (await page.evaluate(PRESET_STATUS)) === 'Modified', await page.evaluate(PRESET_STATUS));
    check(`snapshots ${label}: the row fits the screen`, state.pageScroll <= viewport.width, `${state.pageScroll}`);

    // Save, then a reload keeps the slots.
    await page.evaluate(`(() => {
      const slot = document.querySelector('.hud__preset-save-select');
      slot.value = '0';
      slot.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('.hud__preset-save').click();
    })()`);
    await sleep(100);
    const saved = await page.evaluate(
      `JSON.parse(localStorage.getItem('dotping.userPresets.v2'))[0].settings.snapshots?.map(Boolean)`,
    );
    check(`snapshots ${label}: Save stores the slots in the preset`,
      JSON.stringify(saved) === JSON.stringify([true, true, false, false]), JSON.stringify(saved));
    await sleep(800);
    await loadApp(page, url, viewport);
    state = await bar();
    check(`snapshots ${label}: a reload keeps the slots`, pattern(state, 'filled') === '1100',
      JSON.stringify(state.panel));

    // Pinned: switching only, no Rec. Snap has its own pin, so My Panel can
    // be pinned beside it; Snap sits at the bottom.
    await page.evaluate(`document.querySelector('.hud__group--my .hud__pin-button:not(.hud__my-default)').click()`);
    await page.evaluate(`document.querySelector('.hud__group--snap .hud__pin-button').click()`);
    await page.evaluate(`document.querySelector('.hud__settings-close, .hud__close')?.click()`);
    await sleep(100);
    state = await bar();
    const frontPins = await page.evaluate(`(() => ({
      pins: [...document.querySelectorAll('.pinned-settings .hud__pin-button')]
        .filter((button) => button.getClientRects().length > 0).length,
      snapTitle: document.querySelector('.pinned-settings .hud__group--snap .hud__group-header')
        ?.getClientRects().length ?? 0,
      myTitle: document.querySelector('.pinned-settings .hud__group--my .hud__group-title')
        ?.getClientRects().length ?? 0,
    }))()`);
    check(`snapshots ${label}: the front shows no Pinned buttons and no Snap title, My Panel keeps its title`,
      frontPins.pins === 0 && frontPins.snapTitle === 0 && frontPins.myTitle > 0, JSON.stringify(frontPins));
    check(`snapshots ${label}: pinned Snap shows below a pinned My Panel`,
      JSON.stringify(state.front) === JSON.stringify(['my', 'snap']) && state.pageScroll <= viewport.width,
      JSON.stringify(state.front));
    if (state.pinned) {
      check(`snapshots ${label}: the pinned Snap panel shows the slots without Rec or Del`,
        !state.pinned.hidden && !state.pinned.recShown && !state.pinned.delShown && state.pinned.slots.length === 4,
        JSON.stringify(state.pinned));
      await page.evaluate(`document.querySelectorAll('.pinned-settings .hud__snapshot')[1].click()`);
      await sleep(100);
      state = await bar();
      check(`snapshots ${label}: a slot on the pinned panel switches`,
        state.pinned.slots[1].lit && (await page.evaluate(`${SNAPSHOT_SLIDER}.value`)) === second,
        JSON.stringify(state.pinned));
    } else {
      check(`snapshots ${label}: the pinned Snap panel shows the slots without Rec or Del`, false, 'Snap not pinned in front');
    }

    // Del in Settings empties one slot and disarms itself.
    await page.evaluate(`document.querySelector('.settings-button').click()`);
    await sleep(100);
    await page.evaluate(PRESS_DEL);
    state = await bar();
    check(`snapshots ${label}: Del arms only the filled slots`,
      state.panel.delShown && state.panel.deleting && pattern(state, 'disabled') === '0011',
      JSON.stringify(state.panel));
    await page.evaluate(pressSnapshot(1));
    await sleep(100);
    state = await bar();
    check(`snapshots ${label}: Del empties the tapped slot, turns off and shows Modified`,
      pattern(state, 'filled') === '1000' && !state.panel.deleting
        && (await page.evaluate(PRESET_STATUS)) === 'Modified',
      `${JSON.stringify(state.panel)} ${await page.evaluate(PRESET_STATUS)}`);

    // With its last slot emptied, the pinned Snap panel leaves the front.
    await page.evaluate(PRESS_DEL);
    await page.evaluate(pressSnapshot(0));
    await page.evaluate(`document.querySelector('.hud__close')?.click()`);
    await sleep(100);
    state = await bar();
    check(`snapshots ${label}: a pinned Snap panel without filled slots stays out of the front`,
      !state.front.includes('snap'), JSON.stringify(state.front));

    // A preset without snapshots empties the slots.
    await page.evaluate(selectPreset(FACTORY_WITHOUT_ROWS));
    await sleep(100);
    state = await bar();
    check(`snapshots ${label}: applying a preset without snapshots empties the slots`,
      pattern(state, 'filled') === '0000', JSON.stringify(state.panel));
    await sleep(800);
  }
  await page.evaluate(`${CLEAR_STORAGE}`);
}

// `Copy diff` (spec: `Proposed: copy a change to other snaps`).
const SNAP_COPY = `(() => {
  const group = document.querySelector('#settings-panel .hud__group--snap') ?? document.querySelector('.hud__group--snap');
  const bar = group.querySelector('.hud__snapshots');
  const copy = bar.querySelector('.hud__snapshot-copy');
  const rec = bar.querySelector('.hud__snapshot-rec');
  const panel = group.querySelector('.hud__snap-copy');
  const slotWidths = [...bar.querySelectorAll('.hud__snapshot')].map((b) => Math.round(b.getBoundingClientRect().width));
  return {
    copyShown: !copy.hidden,
    copyDisabled: copy.disabled,
    copyOneLine: Math.abs(copy.getBoundingClientRect().height - rec.getBoundingClientRect().height) < 1,
    rowFits: bar.scrollWidth <= bar.clientWidth + 1,
    slotWidths,
    open: !panel.hidden,
    title: panel.querySelector('.hud__snap-copy-title').textContent,
    items: [...panel.querySelectorAll('.hud__snap-copy-item')].map((row) => row.textContent),
    targets: [...panel.querySelectorAll('.hud__snap-copy-slot')].map((b) => (b.disabled ? 'x' : b.getAttribute('aria-pressed') === 'true' ? '1' : '0')).join(''),
    applyDisabled: panel.querySelector('.hud__snap-copy-actions .hud__button').disabled,
  };
})()`;
const MY_RANGE = (index) => `document.querySelectorAll('.hud__group--my .hud__my-items input[type="range"]')[${index}]`;
const setMyRange = (index, value) => `(() => {
  const input = ${MY_RANGE(index)};
  input.value = ${JSON.stringify(String(value))};
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return input.value;
})()`;
const readMyRange = (index) => `${MY_RANGE(index)}.value`;

async function runSnapCopyDiff(page, url) {
  for (const [label, viewport] of [['1280px', DESKTOP], ['360px', PHONE]]) {
    await page.evaluate(`(() => {
      ${CLEAR_STORAGE};
      localStorage.setItem('dotping.userPresets.v1', ${JSON.stringify(JSON.stringify([{
        name: 'Copy diff',
        settings: { pinnedGroup: null, myPanelItems: ['mode.gravityStrength', 'particles.rim'] },
      }]))});
    })()`);
    await loadApp(page, url, viewport);
    await page.evaluate(selectPreset('user:0'));
    await sleep(100);
    await page.evaluate(`document.querySelector('.settings-button').click()`);
    await page.evaluate(`document.querySelector('.hud__tab[data-tab="snap"]')?.click()`);
    await sleep(150);
    const read = () => page.evaluate(SNAP_COPY);

    let state = await read();
    check(`copy diff ${label}: the button shows, disabled without a base`,
      state.copyShown && state.copyDisabled, JSON.stringify(state));
    check(`copy diff ${label}: Copy diff stays on one line, the row fits and the slots keep a thumb's width`,
      state.copyOneLine && state.rowFits && Math.min(...state.slotWidths) >= 40,
      `${state.copyOneLine} ${state.rowFits} ${state.slotWidths}`);

    // Three slots with different strengths, the same rim.
    const g1 = await page.evaluate(readMyRange(0));
    const rim = await page.evaluate(readMyRange(1));
    await page.evaluate(PRESS_REC);
    await page.evaluate(pressSnapshot(0));
    const g2 = await page.evaluate(setMyRange(0, Number(g1) + 15));
    await page.evaluate(PRESS_REC);
    await page.evaluate(pressSnapshot(1));
    const g3 = await page.evaluate(setMyRange(0, Number(g1) + 30));
    await page.evaluate(PRESS_REC);
    await page.evaluate(pressSnapshot(2));
    state = await read();
    check(`copy diff ${label}: right after Rec there is nothing to copy`, state.copyDisabled, JSON.stringify(state));

    // On slot 1: a new rim (for all) and a new strength (for 1 alone).
    await page.evaluate(pressSnapshot(0));
    const rimNew = await page.evaluate(setMyRange(1, Number(rim) - 30));
    await page.evaluate(setMyRange(0, Number(g1) + 5));
    state = await read();
    check(`copy diff ${label}: a change since the base enables the button`, !state.copyDisabled, JSON.stringify(state));
    await page.evaluate(`document.querySelector('.hud__group--snap .hud__snapshot-copy').click()`);
    state = await read();
    check(`copy diff ${label}: the list names both changes, the filled slots are chosen`,
      state.open && state.title === 'Changed since slot 1'
        && JSON.stringify(state.items) === JSON.stringify(['Ball attraction strength', 'Particle rim %'])
        && state.targets === '111x' && !state.applyDisabled && state.rowFits,
      JSON.stringify(state));
    // Uncheck the strength, then Apply.
    await page.evaluate(`document.querySelector('.hud__snap-copy-item input').click()`);
    await page.evaluate(`document.querySelector('.hud__snap-copy-actions .hud__button').click()`);
    await sleep(100);
    state = await read();
    check(`copy diff ${label}: Apply closes the list and shows Modified`,
      !state.open && (await page.evaluate(PRESET_STATUS)) === 'Modified', JSON.stringify(state));

    const values = [];
    for (const index of [1, 2, 0]) {
      await page.evaluate(pressSnapshot(index));
      await sleep(50);
      values.push([await page.evaluate(readMyRange(0)), await page.evaluate(readMyRange(1))]);
    }
    check(`copy diff ${label}: every slot got the rim and kept its own strength`,
      rimNew !== rim && JSON.stringify(values) === JSON.stringify([[g2, rimNew], [g3, rimNew], [g1, rimNew]]),
      `${JSON.stringify(values)} want ${g1} ${g2} ${g3} rim ${rimNew}`);

    // A preset switch clears the base.
    await page.evaluate(setMyRange(1, Number(rim)));
    await page.evaluate(selectPreset(FACTORY_WITHOUT_ROWS));
    await sleep(100);
    state = await read();
    check(`copy diff ${label}: applying a preset clears the base`, state.copyDisabled && !state.open,
      JSON.stringify(state));
    await sleep(800);
  }
  await page.evaluate(`${CLEAR_STORAGE}`);
}

// The browser's file picker cannot run headless, so it hands out a real file
// handle from the origin's private file system instead.
const FAKE_PICKER = `window.showSaveFilePicker = async () => {
  const root = await navigator.storage.getDirectory();
  return root.getFileHandle('picked-backup.json', { create: true });
};`;

const READ_BACKUP_FILE = `(async () => {
  const root = await navigator.storage.getDirectory();
  const handle = await root.getFileHandle('picked-backup.json');
  return (await handle.getFile()).text();
})()`;

// The file exists only once the app has called the picker and written to it,
// which can take longer than a fixed wait on a busy machine. Reading too early
// throws NotFoundError (see docs/troubleshooting.md).
async function readBackupFileWhenWritten(page, timeoutMs = 3000) {
  const startedAt = Date.now();
  for (;;) {
    try {
      const text = await page.evaluate(READ_BACKUP_FILE);
      if (text) {
        return text;
      }
    } catch (error) {
      if (Date.now() - startedAt >= timeoutMs) {
        throw error;
      }
    }
    if (Date.now() - startedAt >= timeoutMs) {
      return '';
    }
    await sleep(100);
  }
}

// The Start block in the Preset card and the front bar's Restart button.
// Hands a file to the Preset card's Import input, as the file picker would.
async function importThroughInput(page, fileText, fileName = 'import.json') {
  await page.evaluate(`(async () => {
    const input = document.querySelector('.hud__preset input[type="file"]');
    const transfer = new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(fileText)}], ${JSON.stringify(fileName)}, { type: 'application/json' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 200));
  })()`);
}

const SAVED_NAMES = `(JSON.parse(localStorage.getItem('dotping.userPresets.v2')) ?? []).map((preset) => preset?.name ?? null)`;

function smokePreset(name, particleCount) {
  return { name, settings: { particleCount } };
}

async function seedPresets(page, url, viewport, presets, key = 'dotping.userPresets.v2') {
  await page.evaluate(`(() => {
    ${CLEAR_STORAGE};
    localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify(presets))});
  })()`);
  await loadApp(page, url, viewport);
}

// Round 16: Import skips what is saved, asks about same names, and the
// preset lists hold 60 slots.
async function runImportMerge(page, url) {
  // The 30-slot key of 0.2.7 fills the new key once and stays as it was.
  const legacy = JSON.stringify([smokePreset('Old work', 120)]);
  await seedPresets(page, url, DESKTOP, [smokePreset('Old work', 120)], 'dotping.userPresets.v1');
  const migrated = await page.evaluate(`({
    names: ${SAVED_NAMES},
    legacy: localStorage.getItem('dotping.userPresets.v1'),
  })`);
  check('import merge: the old 30-slot key fills the 60-slot key and is left as it was',
    migrated.names.length === 60 && migrated.names[0] === 'Old work' && migrated.legacy === legacy,
    `${migrated.names.length} slots`);

  for (const [label, viewport] of [['1280px', DESKTOP], ['360px', PHONE]]) {
    const saved = [smokePreset('Wave', 100), smokePreset('Rain', 200)];
    await seedPresets(page, url, viewport, saved);
    const savedFile = JSON.stringify({ kind: 'dotping-presets', presets: saved });

    await importThroughInput(page, savedFile);
    const again = await page.evaluate(`({
      status: document.querySelector('.hud__preset-status').textContent,
      panel: Boolean(document.querySelector('.import-review')),
    })`);
    check(`import merge ${label}: reading saved presets again adds nothing and opens no panel`,
      again.status === 'Nothing new (2 already saved)' && !again.panel, again.status);

    const backup = JSON.stringify({
      kind: 'dotping-presets',
      source: 'autosave',
      presets: [smokePreset('Wave', 999), smokePreset('Rain', 200), smokePreset('Snow', 300)],
      working: smokePreset('Autosave working', 400),
    });
    await importThroughInput(page, backup, 'dotping-autosave.json');
    const panel = await page.evaluate(`(() => {
      const dialog = document.querySelector('.import-review');
      if (!dialog) return null;
      const r = dialog.getBoundingClientRect();
      const rows = [...dialog.querySelectorAll('.import-review__row')].map((row) => ({
        kind: row.dataset.kind,
        choice: row.querySelector('select')?.value ?? null,
        outcome: row.querySelector('.import-review__outcome').textContent,
      }));
      return {
        open: dialog.open,
        summary: dialog.querySelector('.import-review__summary').textContent,
        rows,
        left: r.left,
        right: r.right,
        sideScroll: dialog.scrollWidth > dialog.clientWidth,
        pageScroll: document.documentElement.scrollWidth,
      };
    })()`);
    check(`import merge ${label}: the review panel opens with the file's summary`,
      Boolean(panel?.open) && panel.summary === '1 new · 1 already saved · 1 same name, different · work in progress',
      panel?.summary);
    check(`import merge ${label}: same name defaults to a new name, work in progress to Skip`,
      JSON.stringify(panel?.rows.map((row) => [row.kind, row.choice])) === JSON.stringify([
        ['conflict', 'add'], ['new', null], ['working', 'skip'],
      ]) && panel.rows[0].outcome === '→ U03: Wave (2)',
      JSON.stringify(panel?.rows));
    check(`import merge ${label}: the review panel fits the screen`,
      Boolean(panel) && panel.left >= 0 && panel.right <= viewport.width + 1
        && !panel.sideScroll && panel.pageScroll <= viewport.width,
      panel ? `${Math.round(panel.left)}-${Math.round(panel.right)}` : 'none');

    await click(page, '.import-review__confirm');
    await sleep(100);
    const after = await page.evaluate(`({
      status: document.querySelector('.hud__preset-status').textContent,
      names: ${SAVED_NAMES}.slice(0, 5),
      panel: Boolean(document.querySelector('.import-review')),
    })`);
    check(`import merge ${label}: Import adds the new and renamed presets only`,
      after.status === 'Added 2 · Overwrote 0 · Skipped 2' && !after.panel
        && JSON.stringify(after.names) === JSON.stringify(['Wave', 'Rain', 'Wave (2)', 'Snow', null]),
      `${after.status} ${JSON.stringify(after.names)}`);

    const lists = await page.evaluate(`(() => {
      const users = (select) => [...select.querySelectorAll('option')].filter((option) => option.value.startsWith('user:'));
      return {
        front: users(document.querySelector('.front-preset-bar__select')).map((option) => option.textContent),
        settings: users(document.querySelector('.hud__preset-select')).length,
        saveTo: document.querySelectorAll('.hud__preset-save-select option').length,
      };
    })()`);
    check(`import merge ${label}: the front bar lists saved slots only, with their numbers`,
      JSON.stringify(lists.front) === JSON.stringify(['U01: Wave', 'U02: Rain', 'U03: Wave (2)', 'U04: Snow']),
      JSON.stringify(lists.front));
    check(`import merge ${label}: Settings and Save to list all 60 slots`,
      lists.settings === 60 && lists.saveTo === 61, `${lists.settings} / ${lists.saveTo}`);
  }

  // A full list refuses to add, and Cancel writes nothing.
  const full = Array.from({ length: 60 }, (_, index) => smokePreset(`P${index + 1}`, index + 1));
  await seedPresets(page, url, PHONE, full);
  await importThroughInput(page, JSON.stringify([smokePreset('One more', 5000)]));
  const blocked = await page.evaluate(`({
    message: document.querySelector('.import-review__message')?.textContent ?? '',
    disabled: document.querySelector('.import-review__confirm')?.disabled ?? null,
  })`);
  check('import merge: a full list disables Import and says how many slots are missing',
    blocked.message === 'Needs 1 more slot' && blocked.disabled === true, blocked.message);
  await click(page, '.import-review__cancel');
  await sleep(100);
  const cancelled = await page.evaluate(`({
    status: document.querySelector('.hud__preset-status').textContent,
    names: ${SAVED_NAMES},
  })`);
  check('import merge: Cancel writes nothing',
    cancelled.status === 'Import cancelled' && cancelled.names[59] === 'P60' && !cancelled.names.includes('One more'),
    cancelled.status);

  // Replace all: this device's own presets go, the file's fill from U01.
  for (const [label, viewport] of [['1280px', DESKTOP], ['360px', PHONE]]) {
    await seedPresets(page, url, viewport, [smokePreset('Device only', 50), null, smokePreset('Wave', 100)]);
    await importThroughInput(page, JSON.stringify([smokePreset('Wave', 100), smokePreset('Rain', 200)]));
    const merge = await page.evaluate(`(() => {
      const dialog = document.querySelector('.import-review');
      return dialog && {
        mode: dialog.querySelector('.import-review__mode-select').value,
        confirm: dialog.querySelector('.import-review__confirm').textContent,
        replaceHidden: dialog.querySelector('.import-review__replace').hidden,
      };
    })()`);
    check(`import replace ${label}: the panel opens in Merge mode`,
      merge?.mode === 'merge' && merge.confirm === 'Import' && merge.replaceHidden === true,
      JSON.stringify(merge));

    const replace = await page.evaluate(`(() => {
      const dialog = document.querySelector('.import-review');
      const select = dialog.querySelector('.import-review__mode-select');
      select.value = 'replace';
      select.dispatchEvent(new Event('change'));
      const r = dialog.getBoundingClientRect();
      const list = dialog.querySelector('.import-review__list');
      const confirm = dialog.querySelector('.import-review__confirm');
      return {
        summary: dialog.querySelector('.import-review__replace-summary').textContent,
        warning: getComputedStyle(dialog.querySelector('.import-review__warning')).display !== 'none',
        listShown: getComputedStyle(list).display !== 'none',
        confirm: confirm.textContent,
        disabled: confirm.disabled,
        left: r.left,
        right: r.right,
        pageScroll: document.documentElement.scrollWidth,
      };
    })()`);
    check(`import replace ${label}: Replace all shows what it replaces and hides the rows`,
      replace.summary === 'Replaces 2 saved presets with 2 from the file' && replace.warning
        && !replace.listShown && replace.confirm === 'Replace' && !replace.disabled,
      JSON.stringify(replace));
    check(`import replace ${label}: the panel fits the screen`,
      replace.left >= 0 && replace.right <= viewport.width + 1 && replace.pageScroll <= viewport.width,
      `${Math.round(replace.left)}-${Math.round(replace.right)}`);

    await click(page, '.import-review__confirm');
    await sleep(100);
    const replaced = await page.evaluate(`({
      status: document.querySelector('.hud__preset-status').textContent,
      names: ${SAVED_NAMES},
      front: [...document.querySelector('.front-preset-bar__select').querySelectorAll('option')]
        .filter((option) => option.value.startsWith('user:')).map((option) => option.textContent),
    })`);
    check(`import replace ${label}: Replace leaves only the file's presets, from U01`,
      replaced.status === 'Replaced 2 with 2'
        && JSON.stringify(replaced.names.slice(0, 3)) === JSON.stringify(['Wave', 'Rain', null])
        && replaced.names.filter(Boolean).length === 2
        && JSON.stringify(replaced.front) === JSON.stringify(['U01: Wave', 'U02: Rain']),
      `${replaced.status} ${JSON.stringify(replaced.names.slice(0, 3))}`);
  }
  await page.evaluate(`${CLEAR_STORAGE}`);
}

async function runPresetStart(page, url) {
  for (const [label, viewport] of [['1280px', DESKTOP], ['360px', PHONE]]) {
    await loadApp(page, url, viewport);
    const bar = await page.evaluate(`(() => {
      const r = (selector) => document.querySelector(selector)?.getBoundingClientRect() ?? null;
      const restart = r('.front-preset-bar__restart');
      return {
        restart: restart && { left: restart.left, right: restart.right },
        bar: r('.front-preset-bar')?.right ?? null,
        name: r('.front-preset-bar__name')?.width ?? 0,
      };
    })()`);
    check(`preset start ${label}: Restart sits in the front bar`,
      Boolean(bar.restart && bar.restart.right <= bar.bar + 1), JSON.stringify(bar));
    check(`preset start ${label}: the preset name keeps room`, bar.name >= 100, `${Math.round(bar.name)}px`);

    await click(page, '.settings-button');
    await page.evaluate(`document.querySelector('.hud__tab[data-tab="preset"]').click()`);
    await sleep(100);
    const block = await page.evaluate(`(() => {
      const block = document.querySelector('.hud__preset-start');
      const panel = document.getElementById('settings-panel');
      if (!block) return null;
      return {
        right: block.getBoundingClientRect().right,
        rows: [...block.querySelectorAll('.hud__control > span:first-child')].map((span) => span.textContent),
        sideScroll: panel.scrollWidth > panel.clientWidth,
      };
    })()`);
    check(`preset start ${label}: the Start block fits the panel`,
      Boolean(block && block.right <= viewport.width + 1 && !block.sideScroll), JSON.stringify(block));
    check(`preset start ${label}: the Start block has its five rows`,
      JSON.stringify(block?.rows) === JSON.stringify(['Formation', 'Ball X', 'Ball Y', 'Ball speed', 'Particle speed']),
      JSON.stringify(block?.rows));
  }

  await page.evaluate(`(() => {
    const select = document.querySelector('.hud__preset-start select');
    select.value = 'spiral';
    select.dispatchEvent(new Event('change'));
  })()`);
  check('preset start: changing a Start value replays the start',
    (await page.evaluate(PRESET_STATUS)) === 'Start replayed', await page.evaluate(PRESET_STATUS));
  await click(page, '.hud__close');
  await click(page, '.front-preset-bar__restart');
  check('preset start: Restart replays the start', (await page.evaluate(PRESET_STATUS)) === 'Restarted',
    await page.evaluate(PRESET_STATUS));
  // F03 (Hello Tama) starts with the name formation and the Ball at 25% height.
  await page.evaluate(selectPreset('factory:factory-3'));
  await sleep(100);
  const applied = await page.evaluate(`({
    status: document.querySelector('.hud__preset-status')?.textContent ?? '',
    formation: document.querySelector('.hud__preset-start select')?.value ?? '',
  })`);
  check('preset start: applying a factory preset fills the Start block',
    applied.status === 'Applied' && applied.formation === 'name', JSON.stringify(applied));
  await page.evaluate(`${CLEAR_STORAGE}`);
}

async function runAutoBackup(page, url) {
  const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_PICKER });
  try {
    for (const [label, viewport, panelWidth] of [['1280px', DESKTOP, DESKTOP.width], ['360px', PHONE, PHONE.width]]) {
      await loadApp(page, url, viewport);
      await click(page, '.settings-button');
      await page.evaluate(`document.querySelector('.hud__tab[data-tab="preset"]').click()`);
      await sleep(100);
      const row = await page.evaluate(`(() => {
        const r = document.querySelector('.hud__preset-backup').getBoundingClientRect();
        const panel = document.getElementById('settings-panel');
        return {
          text: document.querySelector('.hud__preset-backup-text').textContent,
          right: r.right,
          sideScroll: panel.scrollWidth > panel.clientWidth,
          pageScroll: document.documentElement.scrollWidth,
        };
      })()`);
      check(`Auto Backup ${label}: starts off and fits the panel`,
        row.text === 'Auto Backup: off' && row.right <= panelWidth + 1
          && !row.sideScroll && row.pageScroll <= panelWidth,
        JSON.stringify(row));
    }

    await loadApp(page, url, DESKTOP);
    await click(page, '.settings-button');
    await page.evaluate(`document.querySelector('.hud__tab[data-tab="preset"]').click()`);
    await sleep(100);
    await page.evaluate(`document.querySelector('.hud__preset-backup-action').scrollIntoView({ block: 'center' })`);
    await click(page, '.hud__preset-backup-action');
    const first = JSON.parse(await readBackupFileWhenWritten(page));
    check('Auto Backup: choosing a file writes it at once',
      first.source === 'autosave' && Boolean(first.working?.settings), first.source);
    check('Auto Backup: the row shows the write and offers Stop',
      (await page.evaluate(`document.querySelector('.hud__preset-backup-text').textContent`)).startsWith('Auto Backup: saved')
        && (await page.evaluate(`document.querySelector('.hud__preset-backup-action').textContent`)) === 'Stop');

    await page.evaluate(`(() => {
      const select = document.querySelector('.hud__preset-select');
      select.value = 'factory:factory-3';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    })()`);
    await sleep(300);
    const second = JSON.parse(await page.evaluate(READ_BACKUP_FILE));
    check('Auto Backup: hiding the page writes the changed tuning',
      JSON.stringify(second.working.settings) !== JSON.stringify(first.working.settings));

    await loadApp(page, url, DESKTOP);
    await sleep(200);
    check('Auto Backup: the chosen file is remembered after a reload',
      (await page.evaluate(`document.querySelector('.hud__preset-backup-action').textContent`)) === 'Stop');

    await click(page, '.settings-button');
    await page.evaluate(`document.querySelector('.hud__tab[data-tab="preset"]').click()`);
    await sleep(100);
    await page.evaluate(`document.querySelector('.hud__preset-backup-action').scrollIntoView({ block: 'center' })`);
    await click(page, '.hud__preset-backup-action');
    await sleep(200);
    check('Auto Backup: Stop turns it off',
      (await page.evaluate(`document.querySelector('.hud__preset-backup-text').textContent`)) === 'Auto Backup: off');
  } finally {
    await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await page.evaluate(`${CLEAR_STORAGE}`).catch(() => {});
  }
}

// Audio panel `Output` (spec `Proposed Stereo Impact Sound`): Stereo by
// default (since 2026-11-28), Mono kept on this device across reloads, named
// in the overlay, and voices start without errors. Not covered: whether it sounds
// right; that is the hands-on check.
const OUTPUT_SELECT = `[...document.querySelectorAll('#settings-panel select')].find((select) =>
  select.closest('label, .hud__control, div')?.textContent?.includes('Output'))`;

async function runAudioOutput(page, url) {
  await page.evaluate(`localStorage.removeItem('dotping.audioOutput.v1')`);
  await loadApp(page, `${url}?dbg=audio`, DESKTOP);
  await click(page, '.settings-button');
  await page.evaluate(`document.querySelector('.hud__tab[data-tab="audio"]').click()`);
  await sleep(100);
  const initial = await page.evaluate(`(() => {
    const select = ${OUTPUT_SELECT};
    return select ? { value: select.value, options: [...select.options].map((option) => option.textContent) } : null;
  })()`);
  check('Audio Output: shown with Mono and Stereo, Stereo by default',
    initial?.value === 'stereo' && initial.options.join(',') === 'Mono,Stereo', JSON.stringify(initial));
  check('Audio Output: the overlay names stereo',
    (await page.evaluate(`document.querySelector('.debug')?.textContent ?? ''`)).includes('\naudio_output=stereo\n'));

  await page.evaluate(`(() => {
    const select = ${OUTPUT_SELECT};
    select.value = 'mono';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(200);
  check('Audio Output: Mono is stored for this device',
    (await page.evaluate(`localStorage.getItem('dotping.audioOutput.v1')`)) === 'mono');

  await loadApp(page, `${url}?dbg=audio`, DESKTOP);
  // A real click unlocks the AudioContext, as a user's first tap does.
  await click(page, 'canvas');
  const live = await waitFor('mono voices', () => page.evaluate(`(() => {
    const text = document.querySelector('.debug')?.textContent ?? '';
    const voices = Number(/audio_active_voices=(\\d+)/.exec(text)?.[1] ?? 0);
    const started = /audio_context=running/.test(text) && voices > 0;
    return started ? text : null;
  })()`), 8000).catch(() => null);
  const shown = live ?? await page.evaluate(`document.querySelector('.debug')?.textContent ?? ''`);
  check('Audio Output: Mono survives a reload and voices start',
    Boolean(live) && live.includes('\naudio_output=mono\n'),
    shown.split('\n').filter((line) => /^audio_(output|context|enabled|active_voices)=/.test(line)).join(' '));

  await page.evaluate(`localStorage.removeItem('dotping.audioOutput.v1')`);
}

// The spin sound in the main app (spec `Proposed: the spin sound in the main
// app`): the Audio card's third tab `Spin` holds the six rows, the tone rows
// grey out while it is off, it fits a phone; turned on, the overlay names it,
// and with the motor running the voice sounds. Not covered: how it sounds.
const SPIN_SOUND_PROBE = `(() => {
  const panel = document.querySelector('.hud__audio-panel[data-audio-panel="spin"]');
  const rows = [...(panel?.querySelectorAll('.hud__control') ?? [])];
  const row = (text) => rows.find((element) => element.querySelector('span')?.textContent === text);
  return {
    tabs: [...document.querySelectorAll('.hud__audio-tab')].map((tab) => tab.textContent).join(','),
    // The three tabs stand on one row.
    tabRows: new Set([...document.querySelectorAll('.hud__audio-tab')]
      .map((tab) => Math.round(tab.getBoundingClientRect().top))).size,
    shown: panel ? !panel.hidden : false,
    // A line under the tabs parts them from the rows.
    divider: getComputedStyle(document.querySelector('.hud__audio-tabs')).borderBottomStyle,
    rows: rows.map((element) => element.querySelector('span')?.textContent).join(','),
    disabled: rows.filter((element) => element.querySelector('input, select')?.disabled)
      .map((element) => element.querySelector('span')?.textContent).join(','),
    // \`Retrigger\` (a toggle row, 2026-12-08).
    retrigger: panel?.querySelector('.hud__toggle input')?.checked ?? null,
    retriggerDisabled: panel?.querySelector('.hud__toggle input')?.disabled ?? null,
    choice: row('Spin sound')?.querySelector('select').value ?? null,
    marks: row('Marks')?.querySelector('.hud__value')?.textContent ?? null,
    // \`Volume\`, the last row of each tab, and its value text.
    volumes: ['ball', 'particle', 'spin'].map((id) => {
      const last = [...document.querySelectorAll('.hud__audio-panel[data-audio-panel="' + id + '"] .hud__control')].at(-1);
      return (last?.querySelector('span')?.textContent ?? '') + ' ' + (last?.querySelector('.hud__value')?.textContent ?? '');
    }).join(','),
    line: (document.querySelector('.debug')?.textContent ?? '').split('\\n')
      .find((text) => text.startsWith('spin_sound=')) ?? '',
    scrollWidth: document.documentElement.scrollWidth,
  };
})()`;

// The app keeps its working state across reloads, so the run sets every row
// it changed back through the UI (the next reload saves that).
const setSpinSound = (value) => `(() => {
  const select = document.querySelector('.hud__audio-panel[data-audio-panel="spin"] select');
  select.value = '${value}';
  select.dispatchEvent(new Event('change', { bubbles: true }));
})()`;
const SET_MOTOR = (on, driveTop) => `(() => {
  const spin = document.querySelector('.hud__group--spin');
  const motor = [...spin.querySelectorAll('.hud__toggle')]
    .find((row) => row.querySelector('span')?.textContent === 'Motor').querySelector('input');
  if (motor.checked !== ${on}) motor.click();
  const drive = [...spin.querySelectorAll('.hud__control')]
    .find((row) => row.querySelector('span')?.textContent === 'Motor speed').querySelector('input');
  drive.value = ${driveTop} ? drive.max : '0';
  drive.dispatchEvent(new Event('input', { bubbles: true }));
})()`;

const SET_RETRIGGER = (on) => `(() => {
  const input = document.querySelector('.hud__audio-panel[data-audio-panel="spin"] .hud__toggle input');
  if (input.checked !== ${on}) input.click();
})()`;

// Value texts stay on one line inside their column over each slider's whole
// range (user, 2026-12-05: `1.25 · major 3rd` wrapped while sliding). Sweeps
// every slider of the Audio card's three tabs, then puts each one back.
const AUDIO_VALUE_SWEEP = `(() => {
  const card = document.querySelector('.hud__group--audio');
  const tabs = [...card.querySelectorAll('.hud__audio-tab')];
  const bad = [];
  let rows = 0;
  for (const tab of tabs) {
    tab.click();
    const panel = card.querySelector('.hud__audio-panel[data-audio-panel="' + tab.dataset.audioPanel + '"]');
    for (const row of panel.querySelectorAll('.hud__control')) {
      const input = row.querySelector('input[type="range"]');
      const value = row.querySelector('.hud__value');
      if (!input || !value) continue;
      rows += 1;
      const start = input.value;
      const line = parseFloat(getComputedStyle(value).lineHeight) || 20;
      for (let step = Number(input.min); step <= Number(input.max); step += Number(input.step) || 1) {
        input.value = String(step);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const box = value.getBoundingClientRect();
        const rowBox = row.getBoundingClientRect();
        if (value.scrollWidth > value.clientWidth + 1 || box.height > line * 1.5 || box.right > rowBox.right + 1) {
          bad.push(row.querySelector('span').textContent + ' "' + value.textContent + '" ' + value.scrollWidth + '>' + value.clientWidth);
          break;
        }
      }
      input.value = start;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  tabs.find((tab) => tab.dataset.audioPanel === 'spin').click();
  const waves = [...card.querySelectorAll('.hud__audio-panel[data-audio-panel="spin"] .hud__control--select')]
    .filter((row) => /^Wave /.test(row.querySelector('span').textContent));
  const tops = new Set(waves.map((row) => Math.round(row.getBoundingClientRect().top)));
  const fit = waves.every((row) => {
    const select = row.querySelector('select');
    return select.getBoundingClientRect().right <= row.getBoundingClientRect().right + 1
      && select.getBoundingClientRect().width >= 80;
  });
  return { rows, bad, waves: waves.length, waveRows: tops.size, fit };
})()`;

async function runSpinSound(page, url) {
  for (const viewport of [DESKTOP, PHONE]) {
    const label = viewport === DESKTOP ? 'desktop' : 'phone 360px';
    await loadApp(page, `${url}?debug=1`, viewport);
    // A real click unlocks the AudioContext, as a user's first tap does.
    await click(page, 'canvas');
    await click(page, '.settings-button');
    // On a phone the tab bar scrolls; bring the tab into view first.
    await page.evaluate(`(() => {
      const tab = document.querySelector('.hud__tab[data-tab="audio"]');
      tab.scrollIntoView({ inline: 'center', block: 'nearest' });
      tab.click();
    })()`);
    await sleep(100);
    await click(page, '.hud__audio-tab[data-audio-panel="spin"]');
    // On by default since 2026-12-05: Hum, Sine + Sine, the spin Volume +6 dB.
    const start = await page.evaluate(SPIN_SOUND_PROBE);
    check(`${label}: Audio tabs Ball, Particle, Spin on one row over a dividing line; the Spin tab holds the spin sound rows and Volume`,
      start.tabs === 'Ball,Particle,Spin' && start.shown
        && start.rows === 'Spin sound,Marks,Wave 1,Wave 2,Pitch ratio,Mix,Pegs,Attack,Release,Volume' && start.tabRows === 1
        && start.divider === 'solid' && start.scrollWidth <= viewport.width,
      JSON.stringify(start));
    check(`${label}: Spin sound starts on as Hum (60, Sine + Sine), the rows alive, the overlay names it`,
      start.choice === 'hum' && start.disabled === 'Pegs,Attack,Release' && start.marks === '60 /turn'
        && start.line.startsWith('spin_sound=hum N=60 ') && start.line.includes(' wave=sine+sine ')
        && start.retrigger === false && start.retriggerDisabled === false && start.line.includes(' retrig=off '),
      JSON.stringify(start));
    check(`${label}: each Audio tab ends with Volume: Ball and Particle 0 dB, Spin +6 dB`,
      start.volumes === 'Volume 0 dB,Volume 0 dB,Volume +6 dB', JSON.stringify(start));
    await page.evaluate(setSpinSound('off'));
    await sleep(300);
    const off = await page.evaluate(SPIN_SOUND_PROBE);
    check(`${label}: Off greys the tone rows and Volume and clears the overlay line`,
      off.choice === 'off' && off.disabled === 'Marks,Wave 1,Wave 2,Pitch ratio,Mix,Pegs,Attack,Release,Volume'
        && off.retriggerDisabled === true && off.marks === '60 /turn' && off.line === '',
      JSON.stringify(off));
    await page.evaluate(setSpinSound('hum'));
    await sleep(300);
    const sweep = await page.evaluate(AUDIO_VALUE_SWEEP);
    check(`${label}: every Audio value text stays on one line in its column over the slider's range`,
      sweep.rows === 17 && sweep.bad.length === 0, JSON.stringify(sweep));
    // The impact voices' `Attack` and `Release` (2026-12-11, `Release` was
    // `Sound Len.`): Attack 1 ms by default (the attack before the control).
    const impact = await page.evaluate(`(() => {
      const card = document.querySelector('.hud__group--audio');
      return ['ball', 'particle'].map((id) => {
        card.querySelector('.hud__audio-tab[data-audio-panel="' + id + '"]').click();
        const panel = card.querySelector('.hud__audio-panel[data-audio-panel="' + id + '"]');
        const rows = [...panel.querySelectorAll('.hud__control')];
        const attack = rows.find((row) => row.querySelector('span').textContent === 'Attack');
        return rows.map((row) => row.querySelector('span').textContent).join() + ' '
          + (attack?.querySelector('.hud__value')?.textContent ?? '');
      });
    })()`);
    check(`${label}: Ball and Particle tabs: Wave, Pitch, Spread, Attack, Release, Volume; Attack 1 ms`,
      impact.every((text) => text === 'Wave,Pitch,Spread,Attack,Release,Volume 1 ms'), JSON.stringify(impact));
    check(`${label}: Wave 1 and Wave 2 side by side on one row, each select whole`,
      sweep.waves === 2 && sweep.waveRows === 1 && sweep.fit, JSON.stringify(sweep));
  }
  // With the motor at full drive the voice sounds (its gain is above 0).
  await page.evaluate(`document.querySelector('.hud__tab[data-tab="spin"]').click()`);
  await sleep(100);
  await page.evaluate(SET_MOTOR(true, true));
  const level = await waitFor('spin sound level', () => page.evaluate(`(() => {
    const line = (document.querySelector('.debug')?.textContent ?? '').split('\\n')
      .find((text) => text.startsWith('spin_sound=')) ?? '';
    const value = Number(/level=([0-9.]+)/.exec(line)?.[1] ?? 0);
    return value > 0.005 ? line : null;
  })()`), 8000).catch(() => null);
  check('phone 360px: with the motor running the spin sound sounds (overlay level > 0)',
    Boolean(level), level ?? 'no level');
  // Stereo is the default \`Output\`: the voice is placed by the Ball.
  check('phone 360px: in Stereo the spin sound line shows its pan',
    /level=[0-9.]+ pan=-?[0-9.]+$/.test(level ?? ''), level ?? 'no level');
  // \`Retrigger\` on: the built app's worklet loads (its source comes from
  // the minified envelope) and keeps running while the motor turns; the
  // overlay names the plucks. Then off again (the default).
  await page.evaluate(SET_RETRIGGER(true));
  const plucking = await waitFor('retrigger line', () => page.evaluate(`(() => {
    const line = (document.querySelector('.debug')?.textContent ?? '').split('\\n')
      .find((text) => text.startsWith('spin_sound=')) ?? '';
    return /retrig=4 A=5ms R=300ms rate=[0-9.]+Hz/.test(line) ? line : null;
  })()`), 8000).catch(() => null);
  await sleep(500);
  const still = await page.evaluate(`(document.querySelector('.debug')?.textContent ?? '').split('\\n')
    .find((text) => text.startsWith('spin_sound=')) ?? ''`);
  check('phone 360px: Retrigger on: the worklet loads and runs, the overlay names the plucks',
    Boolean(plucking) && /retrig=4 A=5ms R=300ms rate=[0-9.]+Hz/.test(still), still || 'no line');
  await page.evaluate(SET_RETRIGGER(false));
  // Hum stays on: the default.
  await page.evaluate(SET_MOTOR(false, false));
  await sleep(200);
}

// A preset switch starts the work from its initial state (spec `Proposed: a
// preset switch starts the work from its initial state`): with the motor
// running, `Restart` keeps the spin (light, same work), a switch to the next
// preset (no motor) stops it and its sound; `?presetswitch=keep` keeps the
// old way and says so on the overlay. Also times the switch.
const SPIN_LEVEL = `(() => {
  const line = (document.querySelector('.debug')?.textContent ?? '').split('\\n')
    .find((text) => text.startsWith('spin_sound=')) ?? '';
  return Number(/level=([0-9.]+)/.exec(line)?.[1] ?? 0);
})()`;

async function runPresetSwitch(page, url) {
  const motorRunning = async (query) => {
    await loadApp(page, `${url}?${query}`, DESKTOP);
    await click(page, 'canvas');
    await click(page, '.settings-button');
    await page.evaluate(`document.querySelector('.hud__tab[data-tab="spin"]').click()`);
    await sleep(100);
    await page.evaluate(SET_MOTOR(true, true));
    await click(page, '.settings-button');
    return waitFor('spin sound level', () => page.evaluate(`${SPIN_LEVEL} > 0.005 || null`), 8000)
      .then(() => true).catch(() => false);
  };
  const nextPreset = async () => {
    const startedAt = await page.evaluate('performance.now()');
    await click(page, '.front-preset-bar__step[aria-label="Next preset"]');
    const ms = await page.evaluate(`performance.now() - ${startedAt}`);
    await sleep(400);
    return { level: await page.evaluate(SPIN_LEVEL), ms };
  };

  const running = await motorRunning('debug=1');
  await click(page, '.front-preset-bar__restart');
  await sleep(400);
  const restarted = await page.evaluate(SPIN_LEVEL);
  check('preset switch: Restart is light, the motor\'s spin and its sound go on',
    running && restarted > 0.005, `running=${running} level=${restarted}`);
  const fresh = await nextPreset();
  const freshLines = await page.evaluate(`document.querySelector('.debug')?.textContent ?? ''`);
  check('preset switch: the next preset starts from rest, the spin sound falls silent',
    fresh.level === 0 && !freshLines.includes('preset_switch='), JSON.stringify(fresh));

  const keepRunning = await motorRunning('debug=1&presetswitch=keep');
  const kept = await nextPreset();
  const keepLines = await page.evaluate(`document.querySelector('.debug')?.textContent ?? ''`);
  check('?presetswitch=keep: the old way, the spin and its sound carry over, the overlay says so',
    keepRunning && kept.level > 0 && keepLines.split('\n').includes('preset_switch=keep'),
    JSON.stringify(kept));
  console.log(`preset switch time (desktop, click to handler end): fresh ${fresh.ms.toFixed(1)} ms, keep ${kept.ms.toFixed(1)} ms`);
}

// `Ball Attraction` on the Mode card (shown as `Gravity` until 2026-12-13):
// one foldable section whose title says the mode; `Strength`, `Core` and
// `Reaction` greyed while `Off`. Inside it `Core` and `Core radius`
// (2026-12-02): the slider is greyed out while the core is off, the overlay
// names the core and the radius in use, and the rows fit a phone.
const ATTRACTION_PROBE = `(() => {
  const section = document.querySelector('.hud__group--mode [data-section="mode.attraction"]');
  const rows = section ? [...section.querySelectorAll('.hud__control, .hud__toggle')] : [];
  const named = (name) => rows.find((row) => row.querySelector('label, span')?.textContent === name);
  const toggle = named('Core');
  const radius = named('Core radius');
  const input = (name) => named(name)?.querySelector('input, select');
  const debug = document.querySelector('.debug')?.textContent ?? '';
  return {
    found: Boolean(section && toggle && radius && named('Mode') && named('Strength') && named('Reaction')),
    title: section?.querySelector('summary')?.textContent ?? null,
    mode: input('Mode')?.value ?? null,
    options: [...(input('Mode')?.options ?? [])].map((option) => option.textContent).join(),
    greyed: ['Strength', 'Core', 'Reaction'].map((name) => input(name)?.disabled ?? null),
    checked: toggle?.querySelector('input').checked ?? null,
    disabled: radius?.querySelector('input').disabled ?? null,
    value: radius?.querySelector('.hud__value')?.textContent ?? null,
    core: debug.split(/\\s+/).filter((part) => part.startsWith('gravity_co')).join(' '),
    scrollWidth: document.documentElement.scrollWidth,
  };
})()`;

// Sets the attraction's `Mode` select (`none`, `gravity` or `antigravity`).
const setAttractionMode = (value) => `(() => {
  const section = document.querySelector('.hud__group--mode [data-section="mode.attraction"]');
  const select = [...section.querySelectorAll('.hud__control')]
    .find((row) => row.querySelector('label, span')?.textContent === 'Mode').querySelector('select');
  select.value = '${value}';
  select.dispatchEvent(new Event('change', { bubbles: true }));
})()`;

const clickAttractionCore = `(() => {
  const section = document.querySelector('.hud__group--mode [data-section="mode.attraction"]');
  [...section.querySelectorAll('.hud__toggle')]
    .find((row) => row.querySelector('span')?.textContent === 'Core').querySelector('input').click();
})()`;

const setAttractionCoreRadius = (value) => `(() => {
  const section = document.querySelector('.hud__group--mode [data-section="mode.attraction"]');
  const input = [...section.querySelectorAll('.hud__control')]
    .find((row) => row.querySelector('label, span')?.textContent === 'Core radius').querySelector('input');
  input.value = ${value};
  input.dispatchEvent(new Event('input', { bubbles: true }));
})()`;

async function runGravityCore(page, url) {
  for (const viewport of [DESKTOP, PHONE]) {
    const label = viewport === DESKTOP ? 'desktop' : 'phone 360px';
    await loadApp(page, `${url}?debug=1`, viewport);
    await click(page, '.settings-button');
    await click(page, '.hud__tab[data-tab="mode"]');
    await page.evaluate(`document.querySelector('[data-section="mode.attraction"]').open = true`);
    // Earlier checks may leave the attraction on; start from Off.
    await page.evaluate(setAttractionMode('none'));
    await sleep(300);
    const off = await page.evaluate(ATTRACTION_PROBE);
    check(`${label}: Mode card folds Ball Attraction (Mode, Strength, Core, Core radius, Reaction); title says Off; rows greyed while Off`,
      off.found && off.title === 'Ball Attraction · Off' && off.options === 'Off,Attract,Repel'
        && off.greyed.every((greyed) => greyed === true) && off.disabled === true
        && off.checked === false && off.value === '94' && off.core === '',
      JSON.stringify(off));
    await page.evaluate(setAttractionMode('gravity'));
    await sleep(300);
    const attract = await page.evaluate(ATTRACTION_PROBE);
    check(`${label}: Attract: the title follows, Strength, Core and Reaction live, Core radius still follows Core`,
      attract.title === 'Ball Attraction · Attract' && attract.greyed.every((greyed) => greyed === false)
        && attract.disabled === true,
      JSON.stringify(attract));
    await page.evaluate(clickAttractionCore);
    await sleep(300);
    const on = await page.evaluate(ATTRACTION_PROBE);
    check(`${label}: Core on enables Core radius; overlay names it`,
      on.checked === true && on.disabled === false && on.core === 'gravity_contact=core gravity_core=94',
      JSON.stringify(on));
    await page.evaluate(setAttractionCoreRadius('input.max'));
    await sleep(300);
    const max = await page.evaluate(ATTRACTION_PROBE);
    check(`${label}: Core radius reaches 400; no sideways scroll`,
      max.value === '400' && max.core === 'gravity_contact=core gravity_core=400' && max.scrollWidth <= viewport.width,
      JSON.stringify(max));
    // Leave the working state as it was for the checks that follow.
    await page.evaluate(setAttractionCoreRadius(`'${Math.round(1000 * Math.log(94 / 10) / Math.log(40))}'`));
    await page.evaluate(clickAttractionCore);
    await page.evaluate(setAttractionMode('none'));
    await page.evaluate(`document.querySelector('[data-section="mode.attraction"]').open = false`);
    await sleep(300);
    const reset = await page.evaluate(ATTRACTION_PROBE);
    check(`${label}: Core back off, attraction back Off`,
      reset.checked === false && reset.value === '94' && reset.core === '' && reset.title === 'Ball Attraction · Off',
      JSON.stringify(reset));
  }
}

// Evaluates to the Spin card's rows and the overlay's spin lines.
const SPIN_INPUT_PROBE = `(() => {
  const card = document.querySelector('.hud__group--spin');
  const toggle = [...card.querySelectorAll('.hud__toggle')]
    .find((row) => row.querySelector('span')?.textContent === 'Spin by hand');
  const row = (text) => [...card.querySelectorAll('.hud__control')]
    .find((element) => element.querySelector('label, span')?.textContent === text);
  const motor = [...card.querySelectorAll('.hud__toggle')]
    .find((row) => row.querySelector('span')?.textContent === 'Motor');
  const drive = row('Motor speed');
  const overlay = (document.querySelector('.debug')?.textContent ?? '').split('\\n');
  const spin = overlay.find((line) => line.startsWith('ball_spin='));
  return {
    found: Boolean(toggle && motor && drive),
    gone: !row('Spin input') && !row('Turn by'),
    byHand: toggle?.querySelector('input').checked ?? null,
    motor: motor?.querySelector('input').checked ?? null,
    driveText: drive?.querySelector('.hud__value')?.textContent,
    // Greyed while Motor is off; the scale L, 0, R above the slider.
    driveEnabled: drive ? !drive.querySelector('input').disabled : null,
    scale: [...(drive?.querySelectorAll('.hud__scale span') ?? [])].map((mark) => mark.textContent).join(','),
    // Spin by hand and Motor on one row.
    toggleRows: new Set([toggle, motor].filter(Boolean)
      .map((element) => Math.round(element.getBoundingClientRect().top))).size,
    // The label Motor speed on one line.
    driveLabelFits: drive ? (() => {
      const name = drive.querySelector('span');
      return name.getBoundingClientRect().height <= (parseFloat(getComputedStyle(name).lineHeight) || 20) * 1.5;
    })() : null,
    // The value text on one line inside its column and the row.
    driveFits: drive ? (() => {
      const value = drive.querySelector('.hud__value');
      const line = parseFloat(getComputedStyle(value).lineHeight) || 20;
      return value.scrollWidth <= value.clientWidth + 1 && value.getBoundingClientRect().height <= line * 1.5
        && value.getBoundingClientRect().right <= drive.getBoundingClientRect().right + 1;
    })() : null,
    torqueText: row('Torque')?.querySelector('.hud__value')?.textContent,
    torqueEnabled: row('Torque') ? !row('Torque').querySelector('input').disabled : null,
    lines: overlay.filter((line) => /^(spin_input|turn_by|motor|spin_drive|torque)=/.test(line)).join(' '),
    // The wall press and the wall's grip (Wall friction x Friction).
    wallLine: overlay.find((line) => line.startsWith('wall_press=')) ?? '',
    ballSpin: spin ? Number(spin.slice('ball_spin='.length)) : null,
    scrollWidth: document.documentElement.scrollWidth,
  };
})()`;

// `Spin by hand`, `Motor` and `Motor speed` on the Spin card (the other ways
// are in `Spin Lab`): the connected motor spins the Ball up, off it coasts,
// connected at 0 it brakes, and the overlay names what acts.
async function runSpinInput(page, url) {
  const toggleRow = (text) => page.evaluate(`(() => {
    const card = document.querySelector('.hud__group--spin');
    [...card.querySelectorAll('.hud__toggle')]
      .find((row) => row.querySelector('span')?.textContent === '${text}').querySelector('input').click();
  })()`);
  const toggleByHand = () => toggleRow('Spin by hand');
  const toggleMotor = () => toggleRow('Motor');
  const setSlider = (text, value) => page.evaluate(`(() => {
    const card = document.querySelector('.hud__group--spin');
    const input = [...card.querySelectorAll('.hud__control')]
      .find((row) => row.querySelector('label, span')?.textContent === '${text}').querySelector('input');
    input.value = '${value}';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const setDrive = (value) => setSlider('Motor speed', value);
  const setTorque = (value) => setSlider('Torque', value);
  for (const viewport of [DESKTOP, PHONE]) {
    const label = viewport === DESKTOP ? 'desktop' : 'phone 360px';
    await loadApp(page, `${url}?debug=1`, viewport);
    await click(page, '.settings-button');
    await click(page, '.hud__tab[data-tab="spin"]');
    const off = await page.evaluate(SPIN_INPUT_PROBE);
    check(`${label}: Spin card has Spin by hand and Motor (off) on one row, and Motor speed greyed under L 0 R; no Spin input or Turn by`,
      off.found && off.gone && off.byHand === false && off.motor === false && off.driveText === '0'
        && off.driveEnabled === false && off.scale === 'L,0,R' && off.toggleRows === 1
        && off.torqueText === '1.00x' && off.torqueEnabled === false && off.lines === ''
        && /^wall_press=0\.00 grip=\d\.\d{3}$/.test(off.wallLine),
      JSON.stringify(off));
    await toggleByHand();
    await toggleMotor();
    // Past the top: the slider holds at 1000 rpm.
    await setDrive(100);
    await sleep(1500);
    const on = await page.evaluate(SPIN_INPUT_PROBE);
    check(`${label}: Spin by hand and Motor on; Motor speed right spins the Ball up; 1000 rpm and the label fit; overlay names both`,
      on.byHand === true && on.motor === true && on.driveText === '1000 rpm' && on.ballSpin > 15
        && on.driveEnabled === true && on.driveFits === true && on.driveLabelFits === true
        && on.torqueText === '1.00x' && on.torqueEnabled === true
        && on.lines === 'spin_input=spinFlick turn_by=grip motor=on spin_drive=104.72 torque=1.00x' && on.scrollWidth <= viewport.width,
      JSON.stringify(on));
    // Motor off at R: no load, the Ball coasts (no Spin damping here).
    await toggleMotor();
    await sleep(500);
    const coast = await page.evaluate(SPIN_INPUT_PROBE);
    check(`${label}: Motor off at R: the Ball coasts; the slider keeps its speed, greyed`,
      coast.motor === false && coast.driveText === '1000 rpm' && coast.driveEnabled === false
        && Math.abs(coast.ballSpin - on.ballSpin) < 1.5
        && coast.lines === 'spin_input=spinFlick turn_by=grip',
      JSON.stringify({ coast, before: on.ballSpin }));
    // Motor on at 0: shorted, it brakes (63% gone in one drive time, 0.25 s
    // for the default Ball).
    await setDrive(0);
    await toggleMotor();
    await sleep(1500);
    const brake = await page.evaluate(SPIN_INPUT_PROBE);
    check(`${label}: Motor on at 0 brakes the spin; overlay shows the drive at 0`,
      brake.motor === true && brake.driveText === '0' && brake.ballSpin < coast.ballSpin * 0.5
        && brake.lines === 'spin_input=spinFlick turn_by=grip motor=on spin_drive=0.00 torque=1.00x',
      JSON.stringify({ brake, before: coast.ballSpin }));
    // `Torque` at its top: the row and the overlay say 10x; back to 1x.
    await setTorque(40);
    await sleep(200);
    const strong = await page.evaluate(SPIN_INPUT_PROBE);
    await setTorque(20);
    await sleep(200);
    const back = await page.evaluate(SPIN_INPUT_PROBE);
    check(`${label}: Torque reads 10.0x at the top and 1.00x in the middle; the overlay follows`,
      strong.torqueText === '10.0x' && strong.lines.endsWith('torque=10.00x')
        && back.torqueText === '1.00x' && back.lines.endsWith('torque=1.00x'),
      JSON.stringify({ strong, back }));
    // Leave the working state as it was for the checks that follow.
    await toggleMotor();
    await toggleByHand();
    await sleep(300);
    const reset = await page.evaluate(SPIN_INPUT_PROBE);
    check(`${label}: spin by hand and Motor back off`,
      reset.byHand === false && reset.motor === false && reset.driveText === '0' && reset.lines === '',
      JSON.stringify(reset));
  }
}

// The Spin tab (spec `Proposed: a Spin tab`): its rows in order, under
// `Ball` and `Dots`; the Ball and Particles cards no longer hold them.
const SPIN_CARD_PROBE = `(() => {
  // A pair of rows (Spin by hand + Motor) reads as both labels.
  const label = (row) => row.classList.contains('hud__pair')
    ? [...row.children].map((child) => child.querySelector('label, span')?.textContent ?? '').join(' + ')
    : row.querySelector('label, span')?.textContent ?? '';
  const subgroups = (selector) => [...document.querySelectorAll(selector)].map((group) => ({
    title: group.querySelector('.hud__subgroup-title')?.textContent,
    rows: [...group.querySelector('.hud__subgroup-body').children].map(label),
  }));
  const spin = document.querySelector('.hud__group--spin');
  return {
    title: spin?.querySelector('.hud__group-title')?.textContent,
    pin: Boolean(spin?.querySelector('.hud__group-title-action')),
    groups: subgroups('.hud__group--spin .hud__subgroup'),
    ballMotion: subgroups('[data-section="ball.details"] .hud__subgroup')
      .find((group) => group.title === 'Motion')?.rows ?? [],
    // The Crawler group (shown only for Crawler) comes before Motion.
    particleMotion: subgroups('[data-section="particles.details"] .hud__subgroup')
      .find((group) => group.title === 'Motion')?.rows ?? [],
    particleMain: [...document.querySelector('.hud__group--particles').children]
      .map((child) => child.classList.contains('hud__skin-main') ? child.firstElementChild : child)
      .filter((child) => child.classList.contains('hud__control'))
      .map((child) => child.querySelector('label, span')?.textContent),
    scrollWidth: document.documentElement.scrollWidth,
  };
})()`;

// `Spin set` (2026-12-13): the Spin card's first row, one press. Both
// shapes' `Turn` to `Spin`, `Spin by hand` on, `Friction` and `Wall friction`
// raised to 0.500; pressed again, nothing more changes. The rows are put
// back afterwards for the checks that follow.
const SPIN_SET_STATE = `(() => {
  const row = (card, name, selector) => [...document.querySelectorAll('.hud__group--' + card + ' .hud__control, .hud__group--' + card + ' .hud__toggle')]
    .find((control) => control.querySelector('label, span')?.textContent === name && control.querySelector(selector));
  const turn = (card) => row(card, 'Turn', 'select')?.querySelector('select');
  const range = (name) => row('interaction', name, 'input[type="range"]');
  const hand = row('spin', 'Spin by hand', 'input')?.querySelector('input');
  const spin = document.querySelector('.hud__group--spin');
  const first = [...spin.children].find((child) => !child.classList.contains('hud__group-header'));
  return {
    first: first?.querySelector('button')?.textContent ?? null,
    turns: [turn('ball')?.value, turn('particles')?.value],
    hand: hand?.checked ?? null,
    friction: range('Friction')?.querySelector('.hud__value')?.textContent ?? null,
    wall: range('Wall friction')?.querySelector('.hud__value')?.textContent ?? null,
    sliders: [range('Friction'), range('Wall friction')].map((control) => control?.querySelector('input').value),
  };
})()`;

const restoreSpinSet = (before) => `(() => {
  const before = ${JSON.stringify(before)};
  const row = (card, name, selector) => [...document.querySelectorAll('.hud__group--' + card + ' .hud__control, .hud__group--' + card + ' .hud__toggle')]
    .find((control) => control.querySelector('label, span')?.textContent === name && control.querySelector(selector));
  ['ball', 'particles'].forEach((card, index) => {
    const select = row(card, 'Turn', 'select').querySelector('select');
    select.value = before.turns[index];
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  ['Friction', 'Wall friction'].forEach((name, index) => {
    const input = row('interaction', name, 'input[type="range"]').querySelector('input');
    input.value = before.sliders[index];
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const hand = row('spin', 'Spin by hand', 'input').querySelector('input');
  if (hand.checked !== before.hand) hand.click();
})()`;

async function runSpinSet(page, url) {
  await loadApp(page, `${url}?debug=1`, DESKTOP);
  await click(page, '.settings-button');
  await click(page, '.hud__tab[data-tab="spin"]');
  const before = await page.evaluate(SPIN_SET_STATE);
  const pressSpinSet = `[...document.querySelectorAll('.hud__group--spin button')].find((button) => button.textContent === 'Spin set').click()`;
  await page.evaluate(pressSpinSet);
  await sleep(300);
  const after = await page.evaluate(SPIN_SET_STATE);
  check('Spin set heads the Spin card; one press: Turn Spin on both, Spin by hand on, Friction and Wall friction 0.500',
    before.first === 'Spin set' && after.turns.join() === 'spin,spin' && after.hand === true
      && after.friction === '0.500' && after.wall === '0.500',
    JSON.stringify({ before, after }));
  await page.evaluate(pressSpinSet);
  await sleep(300);
  const again = await page.evaluate(SPIN_SET_STATE);
  check('Spin set pressed again changes nothing more; the preset shows Modified',
    JSON.stringify(again) === JSON.stringify(after) && (await page.evaluate(PRESET_STATUS)) === 'Modified',
    JSON.stringify(again));
  await page.evaluate(restoreSpinSet(before));
  await sleep(300);
  const restored = await page.evaluate(SPIN_SET_STATE);
  check('Spin set check leaves the rows as they were',
    JSON.stringify(restored) === JSON.stringify(before), JSON.stringify({ before, restored }));
}

async function runSpinCard(page, url) {
  for (const viewport of [DESKTOP, PHONE]) {
    const label = viewport === DESKTOP ? 'desktop' : 'phone 360px';
    await loadApp(page, `${url}?debug=1`, viewport);
    await click(page, '.settings-button');
    await click(page, '.hud__tab[data-tab="spin"]');
    const probe = await page.evaluate(SPIN_CARD_PROBE);
    const rows = probe.groups.map((group) => `${group.title}: ${group.rows.join(', ')}`).join(' | ');
    check(`${label}: Spin tab holds the spin rows under Ball and Dots, in order, with a pin`,
      probe.title === 'Spin' && probe.pin
        && rows === 'Ball: Spin by hand + Motor, Motor speed, Torque, Spin damping, Swerve, Strength | Dots: Spin damping'
        && probe.scrollWidth <= viewport.width,
      JSON.stringify({ rows, title: probe.title, pin: probe.pin, scrollWidth: probe.scrollWidth }));
    // The dots' `Resistance` (2026-12-20) sits by their `Damping`; a note
    // such as `· overlap only` may follow its name.
    check(`${label}: Ball and Particles Motion keep only their own rows`,
      probe.ballMotion.join() === 'Ball mode,Damping'
        && probe.particleMotion.map((name) => name.split(' · ')[0]).join() === 'Damping,Resistance',
      JSON.stringify({ ball: probe.ballMotion, particles: probe.particleMotion }));
    // `Shape` first and its skin under it (the user, 2026-12-20).
    check(`${label}: Particles main rows are Shape, Skin, Count, Size, Size spread, Weight, Color`,
      probe.particleMain.join() === 'Shape,Skin,Count,Size,Size spread,Weight,Color', probe.particleMain.join());
    // `Size spread` (2026-12-11): the value text on one line over the whole
    // slider (measured against the column), `×2.00` at the end, and the
    // overlay names the spread.
    // On the Particles tab, so the row is laid out and measured.
    await page.evaluate(`(() => {
      const tab = document.querySelector('.hud__tab[data-tab="particles"]');
      tab.scrollIntoView({ inline: 'center', block: 'nearest' });
      tab.click();
    })()`);
    await sleep(100);
    const spread = await page.evaluate(`(() => {
      const row = [...document.querySelectorAll('.hud__group--particles > .hud__control')]
        .find((control) => control.querySelector('span')?.textContent === 'Size spread');
      const input = row.querySelector('input[type="range"]');
      const value = row.querySelector('.hud__value');
      const line = parseFloat(getComputedStyle(value).lineHeight) || 20;
      // The value column's own width (the grid track), not the value box: a
      // grid item grows past its track to hold its text (2026-12-11: the
      // text ran two characters past the column on iPad and PC while the
      // box test passed).
      const track = parseFloat(getComputedStyle(row).gridTemplateColumns.split(' ').pop());
      const textWidth = () => {
        const range = document.createRange();
        range.selectNodeContents(value);
        return range.getBoundingClientRect().width;
      };
      const bad = [];
      let widest = 0;
      for (let step = Number(input.min); step <= Number(input.max) + 1e-9; step += Number(input.step)) {
        input.value = String(step);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const box = value.getBoundingClientRect();
        widest = Math.max(widest, textWidth());
        if (value.scrollWidth > value.clientWidth + 1 || box.height > line * 1.5
          || box.right > row.getBoundingClientRect().right + 1 || textWidth() > track + 1) {
          bad.push(value.textContent);
        }
      }
      return { end: value.textContent, bad, track, widest: Math.round(widest) };
    })()`);
    await sleep(400);
    const spreadLine = (await page.evaluate(`document.querySelector('.debug')?.textContent ?? ''`))
      .split('\n').find((line) => line.includes('size_spread=')) ?? '';
    await page.evaluate(`(() => {
      const row = [...document.querySelectorAll('.hud__group--particles > .hud__control')]
        .find((control) => control.querySelector('span')?.textContent === 'Size spread');
      const input = row.querySelector('input[type="range"]');
      input.value = '0';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    check(`${label}: Size spread reads ×2.00 at the end, inside its column over the whole slider; the overlay names it`,
      spread.end === '×2.00' && spread.bad.length === 0 && spreadLine.includes('size_spread=1.00 r='),
      JSON.stringify({ ...spread, spreadLine }));
    // `Tilt` (2026-12-11): the last two Mode rows; `Tilt strength` greyed
    // while `Off`; in `Fixed` its value text stays on one line inside its
    // column over the whole slider, `10.0G` at the end; the overlay names it.
    await page.evaluate(`(() => {
      const tab = document.querySelector('.hud__tab[data-tab="mode"]');
      tab.scrollIntoView({ inline: 'center', block: 'nearest' });
      tab.click();
    })()`);
    await sleep(100);
    const tilt = await page.evaluate(`(() => {
      const rows = [...document.querySelectorAll('.hud__group--mode .hud__control')];
      const named = (name) => rows.find((control) => control.querySelector('span')?.textContent === name);
      const modeRow = named('Tilt');
      const row = named('Tilt strength');
      const labels = rows.map((control) => control.querySelector('span')?.textContent ?? '');
      const input = row.querySelector('input[type="range"]');
      const greyedWhileOff = input.disabled && row.classList.contains('is-disabled');
      const select = modeRow.querySelector('select');
      select.value = 'fixed';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      const liveInFixed = !input.disabled;
      const value = row.querySelector('.hud__value');
      const line = parseFloat(getComputedStyle(value).lineHeight) || 20;
      const track = parseFloat(getComputedStyle(row).gridTemplateColumns.split(' ').pop());
      const textWidth = () => {
        const range = document.createRange();
        range.selectNodeContents(value);
        return range.getBoundingClientRect().width;
      };
      const bad = [];
      for (let step = Number(input.min); step <= Number(input.max) + 1e-9; step += 10 * Number(input.step)) {
        input.value = String(Math.min(step, Number(input.max)));
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const box = value.getBoundingClientRect();
        if (value.scrollWidth > value.clientWidth + 1 || box.height > line * 1.5
          || box.right > row.getBoundingClientRect().right + 1 || textWidth() > track + 1) {
          bad.push(value.textContent);
        }
      }
      input.value = input.max;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return { last: labels.slice(-3, -1), greyedWhileOff, liveInFixed, end: value.textContent, bad };
    })()`);
    await sleep(400);
    const tiltLine = (await page.evaluate(`document.querySelector('.debug')?.textContent ?? ''`))
      .split('\n').find((line) => line.includes('tilt=')) ?? '';
    // Stage 2 (2026-12-13): `Dead zone` closes the Mode card, greyed unless
    // `Device`; its value text stays on one line over the whole slider. On
    // a PC without a sensor `Device` runs as `Off` and the overlay says so
    // (`tap` where the browser asks for permission first, as Chrome does).
    const dead = await page.evaluate(`(() => {
      const rows = [...document.querySelectorAll('.hud__group--mode .hud__control')];
      const named = (name) => rows.find((control) => control.querySelector('span')?.textContent === name);
      const select = named('Tilt').querySelector('select');
      const row = named('Dead zone');
      const input = row.querySelector('input[type="range"]');
      const greyedInFixed = input.disabled && row.classList.contains('is-disabled');
      const startText = row.querySelector('.hud__value').textContent;
      select.value = 'device';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      const liveInDevice = !input.disabled;
      const value = row.querySelector('.hud__value');
      const line = parseFloat(getComputedStyle(value).lineHeight) || 20;
      const track = parseFloat(getComputedStyle(row).gridTemplateColumns.split(' ').pop());
      const textWidth = () => {
        const range = document.createRange();
        range.selectNodeContents(value);
        return range.getBoundingClientRect().width;
      };
      const bad = [];
      for (let step = Number(input.min); step <= Number(input.max); step += Number(input.step)) {
        input.value = String(step);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        const box = value.getBoundingClientRect();
        if (value.scrollWidth > value.clientWidth + 1 || box.height > line * 1.5
          || box.right > row.getBoundingClientRect().right + 1 || textWidth() > track + 1) {
          bad.push(value.textContent);
        }
      }
      const end = value.textContent;
      input.value = '3';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const labels = rows.map((control) => control.querySelector('span')?.textContent ?? '');
      return { last: labels.slice(-3), greyedInFixed, startText, liveInDevice, end, bad };
    })()`);
    await sleep(1500);
    const deviceLine = (await page.evaluate(`document.querySelector('.debug')?.textContent ?? ''`))
      .split('\n').find((line) => line.includes('tilt=')) ?? '';
    await page.evaluate(`(() => {
      const modeRow = [...document.querySelectorAll('.hud__group--mode .hud__control')]
        .find((control) => control.querySelector('span')?.textContent === 'Tilt');
      const select = modeRow.querySelector('select');
      select.value = 'off';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    check(`${label}: Tilt rows close the Mode card; strength greyed while Off, reads 10.0G at the end inside its column; the overlay names it`,
      tilt.last.join() === 'Tilt,Tilt strength' && tilt.greyedWhileOff && tilt.liveInFixed
        && tilt.end === '10.0G' && tilt.bad.length === 0 && tiltLine.startsWith('tilt=fixed g=10.00 dir=90'),
      JSON.stringify({ ...tilt, tiltLine }));
    check(`${label}: Dead zone closes the Mode card, greyed but in Device, 0° to 10° inside its column; Device without a sensor runs as Off and says so`,
      dead.last.join() === 'Tilt,Tilt strength,Dead zone' && dead.greyedInFixed && dead.startText === '3°'
        && dead.liveInDevice && dead.end === '10°' && dead.bad.length === 0
        && /^tilt=device g=10\.00 dead=3 share=- dir=- sensor=(tap|none|waiting)$/.test(deviceLine),
      JSON.stringify({ ...dead, deviceLine }));
    // The Ball card's `Skin` draws the marble (spec `Proposed: tidy the Ball
    // card, and a Skin choice`); the overlay says which.
    const skinOverlay = async (value) => {
      await page.evaluate(`(() => {
        const select = [...document.querySelectorAll('.hud__group--ball > .hud__skin-main > .hud__control--select')]
          .find((row) => row.textContent.startsWith('Skin')).querySelector('select');
        select.value = '${value}';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await sleep(400);
      return (await page.evaluate(`document.querySelector('.debug')?.textContent ?? ''`))
        .split('\n').filter((line) => line.startsWith('ball_skin=')).join();
    };
    const swirl = await skinOverlay('swirl');
    const plain = await skinOverlay('off');
    check(`${label}: Skin Swirl draws the marble, Plain the palette Ball (overlay)`,
      swirl.startsWith('ball_skin=marble:swirl') && plain === '', JSON.stringify({ swirl, plain }));
    await checkParticleSkinRows(page, label);
    await checkBallSkinRows(page, label);
  }
}

// The Ball card's `Skin` rows, as on the Particles card (spec `Proposed: one
// skin vocabulary for the Ball and the dots`): `Palette colors` draws the
// simple design tinted by the Ball's colour, `Own colors` the detailed
// marble; `Gloss` off names itself on the overlay; `Glass` shows only
// `Palette colors`, `Strobe` only `Own colors`; `Rim` greys out under a
// drawn skin.
const BALL_SKIN_PROBE = `(() => {
  const card = document.querySelector('.hud__group--ball');
  const skin = card.querySelector(':scope > .hud__skin-main > .hud__control--select:first-child');
  const color = card.querySelector(':scope > .hud__skin-main > .hud__control--select + .hud__control--select');
  const gloss = card.querySelector(':scope > .hud__skin-sub > .hud__toggle');
  const rim = [...card.querySelectorAll('[data-section="ball.details"] .hud__toggle')]
    .find((row) => row.textContent.trim() === 'Rim');
  const besideAndUnder = (skin, color, gloss) => {
    const a = skin?.querySelector('select')?.getBoundingClientRect();
    const b = color?.querySelector('select')?.getBoundingClientRect();
    const g = gloss?.getBoundingClientRect();
    return Boolean(a && b && g) && a.width > 0 && Math.abs(a.top - b.top) < 1 && b.left >= a.right
      && Math.abs(g.left - a.left) <= 6 && g.top >= a.bottom - 1;
  };
  const overlay = (document.querySelector('.debug')?.textContent ?? '')
    .split('\\n').filter((line) => line.startsWith('ball_skin=')).join();
  return {
    skin: skin?.querySelector('select').value,
    color: color && { value: color.querySelector('select').value, disabled: color.querySelector('select').disabled,
      options: [...color.querySelectorAll('option')].map((o) => o.textContent).join() },
    gloss: gloss && { checked: gloss.querySelector('input').checked, disabled: gloss.querySelector('input').disabled },
    rimDisabled: rim?.querySelector('input')?.disabled ?? null,
    aligned: besideAndUnder(skin, color, gloss),
    overlay,
  };
})()`;

async function checkBallSkinRows(page, label) {
  const set = (which, value) => page.evaluate(`(() => {
    const card = document.querySelector('.hud__group--ball');
    const row = '${which}' === 'color'
      ? card.querySelector(':scope > .hud__skin-main > .hud__control--select + .hud__control--select')
      : card.querySelector(':scope > .hud__skin-main > .hud__control--select:first-child');
    const select = row.querySelector('select');
    select.value = '${value}';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const clickGloss = () => page.evaluate(
    `document.querySelector('.hud__group--ball > .hud__skin-sub > .hud__toggle input').click()`,
  );
  const probe = async () => {
    await sleep(400);
    return page.evaluate(BALL_SKIN_PROBE);
  };
  await page.evaluate(`document.querySelector('.hud__tab[data-tab="ball"]').click()`);
  await set('skin', 'off');
  const plain = await probe();
  await set('skin', 'swirl');
  const marble = await probe();
  await set('color', 'tint');
  const simple = await probe();
  await clickGloss();
  const matt = await probe();
  await set('skin', 'glass');
  const glass = await probe();
  await set('skin', 'strobe');
  const strobe = await probe();
  await set('skin', 'onionskin');
  const onionskin = await probe();
  check(`${label}: Ball Skin rows as on the Particles card: Own colors by default, Palette colors draws the simple design, Gloss, one-way designs, Rim greyed`,
    plain.aligned && plain.color?.options === 'Palette colors,Own colors'
      && plain.color.value === 'own' && plain.color.disabled && plain.gloss?.disabled && plain.rimDisabled === false
      && plain.overlay === ''
      && marble.overlay.startsWith('ball_skin=marble:swirl') && !marble.color.disabled && marble.rimDisabled === true
      && simple.overlay.startsWith('ball_skin=simple:swirl spin_blur=')
      && matt.overlay.startsWith('ball_skin=simple:swirl gloss=off') && matt.gloss.checked === false
      && glass.overlay.startsWith('ball_skin=simple:glass gloss=off') && glass.color.value === 'tint' && glass.color.disabled
      && strobe.overlay.startsWith('ball_skin=simple:strobe gloss=off') && strobe.color.value === 'tint' && !strobe.color.disabled
      && onionskin.overlay.startsWith('ball_skin=simple:onionskin gloss=off') && onionskin.color.value === 'tint' && !onionskin.color.disabled,
    JSON.stringify({ plain, marble, simple, matt, glass, strobe, onionskin }));
  // Back to today's look.
  await set('skin', 'swirl');
  await set('color', 'own');
  await clickGloss();
  await set('skin', 'off');
  const back = await probe();
  check(`${label}: Ball Skin back to Plain, Own colors, gloss on`,
    back.overlay === '' && back.color.value === 'own' && back.gloss.checked, JSON.stringify(back));
  await checkBallKoiRows(page, label);
  await checkBallCrawlerRows(page, label);
  await page.evaluate(`document.querySelector('.hud__tab[data-tab="spin"]').click()`);
}

// The Ball's `Shape` `Crawler` (spec `Proposed: Crawler for the Ball's
// Shape`): `Skin` and `Pattern` under `Shape`, `Build`, `Squirm`, `Body wave`
// first in `Details`; `Turn`, the effects and `Rim` greyed; `Color` only
// under `Plain`; the overlay names it with its canvas.
const BALL_CRAWLER_PROBE = `(() => {
  const card = document.querySelector('.hud__group--ball');
  const shown = (element) => Boolean(element) && element.getClientRects().length > 0;
  const details = card.querySelector('[data-section="ball.details"]');
  if (details && 'open' in details) details.open = true;
  const line = card.querySelector(':scope > .hud__crawler');
  const body = card.querySelector('.hud__crawler--details');
  const rows = [line, body].filter(Boolean).flatMap((block) => [...block.querySelectorAll('.hud__control, .hud__toggle')]);
  const nameOf = (row) => (row.querySelector('span')?.textContent ?? row.textContent).trim();
  const named = (name) => [...card.querySelectorAll('.hud__control, .hud__toggle')]
    .find((item) => nameOf(item).startsWith(name));
  const off = (name) => named(name)?.querySelector('select, input')?.disabled ?? null;
  const effects = [...card.querySelectorAll(':scope > .hud__effect-toggles .hud__toggle input')];
  return {
    line: shown(line),
    body: shown(body),
    bodyFirst: body ? body.parentElement.firstElementChild === body : null,
    marbles: shown(card.querySelector(':scope > .hud__skin-main')),
    rows: rows.filter(shown).map(nameOf).join(),
    oneLine: rows.filter(shown).every((row) => row.getBoundingClientRect().height < 48),
    turn: off('Turn'),
    effects: effects.map((input) => input.disabled).join(),
    rim: [...card.querySelectorAll('[data-section="ball.details"] .hud__toggle')]
      .find((row) => row.textContent.trim() === 'Rim')?.querySelector('input')?.disabled ?? null,
    color: off('Color'),
    wave: off('Body wave'),
    help: shown(body?.querySelector('.hud__help-link')),
    scrollWidth: document.documentElement.scrollWidth - innerWidth,
    overlay: (document.querySelector('.debug')?.textContent ?? '')
      .split('\\n').filter((text) => text.startsWith('ball_crawler=')).join(),
  };
})()`;

async function checkBallCrawlerRows(page, label) {
  const card = '.hud__group--ball';
  const probe = async () => {
    await sleep(600);
    return page.evaluate(BALL_CRAWLER_PROBE);
  };
  const select = (selector, value) => page.evaluate(`(() => {
    const select = ${selector};
    select.value = '${value}';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const shape = (value) => select(`[...document.querySelectorAll('${card} > .hud__control--select')]
    .find((row) => row.textContent.startsWith('Shape')).querySelector('select')`, value);
  const pick = (name, value) => select(`[...document.querySelectorAll('${card} .hud__control')]
    .find((item) => (item.querySelector('span')?.textContent ?? '').startsWith('${name}')).querySelector('select')`, value);
  const skin = (value) => select(`document.querySelector('${card} > .hud__crawler select')`, value);
  const circle = await probe();
  await shape('crawler');
  const larva = await probe();
  await skin('plain');
  const plain = await probe();
  await skin('larva');
  await pick('Body wave', 'one');
  const waved = await probe();
  await pick('Build', 'stout');
  const stout = await probe();
  await pick('Build', 'slender');
  await pick('Body wave', 'off');
  await shape('circle');
  const back = await probe();
  check(`${label}: the Ball's Crawler: Skin and Pattern under Shape, Build, Squirm and Body wave first in Details on one line; Turn, effects and Rim greyed; Color under Plain only; the overlay names it`,
    !circle.line && !circle.body && circle.marbles && circle.overlay === ''
      && larva.line && larva.body && larva.bodyFirst && !larva.marbles && larva.help
      && larva.rows === 'Skin,Pattern · snake only,Build,Squirm,Body wave' && larva.oneLine
      && larva.turn === true && larva.effects === 'true,true,true' && larva.rim === true && larva.color === true
      && /^ball_crawler=slender:larva canvas=\d+x\d+$/.test(larva.overlay)
      && plain.color === false && plain.overlay.startsWith('ball_crawler=slender:plain')
      && waved.overlay.startsWith('ball_crawler=slender:larva:wave=one') && waved.wave === false
      && stout.rows.endsWith('Body wave · n/a') && stout.wave === true && !stout.overlay.includes(':wave=')
      && [larva, plain, waved, stout].every((probe) => probe.oneLine && probe.scrollWidth <= 0)
      && !back.line && back.marbles && back.overlay === '',
    JSON.stringify({ circle, larva, plain, waved, stout, back }));
}

// The Ball card's `Skin` while `Shape` is `Fish`: `Plain` or one `Koi`
// coat (spec `Proposed: Koi for the Ball's Fish`).
const BALL_KOI_PROBE = `(() => {
  const card = document.querySelector('.hud__group--ball');
  const shown = (element) => Boolean(element) && element.getClientRects().length > 0;
  const list = card.querySelector('.koi-picker');
  const color = [...card.querySelectorAll(':scope > .hud__control--select')]
    .find((row) => row.querySelector('span')?.textContent === 'Color');
  const rim = [...card.querySelectorAll('[data-section="ball.details"] .hud__toggle')]
    .find((row) => row.textContent.trim() === 'Rim');
  const effectOn = [...card.querySelectorAll(':scope > .hud__effect-toggles .hud__toggle')]
    .some((row) => row.querySelector('input').checked);
  return {
    marbles: shown(card.querySelector(':scope > .hud__skin-main')),
    fish: shown(card.querySelector('.hud__fish-skin select')),
    options: [...card.querySelectorAll('.hud__fish-skin option')].map((o) => o.textContent).join(),
    list: shown(list),
    radios: list.querySelectorAll('input[type="radio"]').length,
    buttons: [...list.querySelectorAll('.koi-picker__head button')].filter(shown).length,
    head: list.querySelector('.koi-picker__head span')?.textContent,
    ticked: [...list.querySelectorAll('label')].filter((item) => item.querySelector('input').checked)
      .map((item) => item.textContent).join(),
    locked: list.querySelectorAll('input:disabled').length,
    cut: [...list.querySelectorAll('label')].filter((item) => item.scrollWidth > item.clientWidth).length,
    colorRight: color.querySelector('select').disabled === (shown(list) && !effectOn),
    rimDisabled: rim?.querySelector('input')?.disabled ?? null,
    scrollWidth: document.documentElement.scrollWidth - innerWidth,
    overlay: (document.querySelector('.debug')?.textContent ?? '')
      .split('\\n').filter((line) => line.startsWith('ball_fish=')).join(),
  };
})()`;

async function checkBallKoiRows(page, label) {
  const card = '.hud__group--ball';
  const probe = async () => {
    await sleep(600);
    return page.evaluate(BALL_KOI_PROBE);
  };
  const select = (selector, value) => page.evaluate(`(() => {
    const select = ${selector};
    select.value = '${value}';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const shape = (value) => select(`[...document.querySelectorAll('${card} > .hud__control--select')]
    .find((row) => row.textContent.startsWith('Shape')).querySelector('select')`, value);
  const fishSkin = (value) => select(`document.querySelector('${card} .hud__fish-skin select')`, value);
  const pick = (name) => page.evaluate(`[...document.querySelectorAll('${card} .koi-picker label')]
    .find((item) => item.textContent === '${name}').querySelector('input').click()`);
  const circle = await probe();
  await shape('fish');
  const plain = await probe();
  await fishSkin('koi');
  const koi = await probe();
  await pick('Karasu');
  const karasu = await probe();
  check(`${label}: the Ball's Fish has its own Skin, Plain by default; Koi opens a one-choice list, Kohaku first, and draws the coat`,
    circle.marbles && !circle.fish && !circle.list
      && !plain.marbles && plain.fish && plain.options === 'Plain,Koi' && !plain.list && plain.overlay === ''
      && plain.colorRight && plain.rimDisabled === false
      && koi.list && koi.radios === 10 && koi.buttons === 0 && koi.head === 'Koi: Kohaku' && koi.ticked === 'Kohaku'
      && koi.locked === 0 && koi.colorRight && koi.rimDisabled === true
      && /^ball_fish=koi:kohaku texels=\d+\/r paint=\d+ms$/.test(koi.overlay)
      && karasu.ticked === 'Karasu' && karasu.head === 'Koi: Karasu' && karasu.overlay.startsWith('ball_fish=koi:karasu '),
    JSON.stringify({ circle, plain, koi, karasu }));
  check(`${label}: the Ball's koi list: names whole, no sideways scroll`,
    koi.cut === 0 && koi.scrollWidth <= 0, JSON.stringify(koi));
  // Back to today's look.
  await pick('Kohaku');
  await fishSkin('off');
  await shape('circle');
  const back = await probe();
  check(`${label}: the Ball back to the Circle, the koi list hidden`,
    back.marbles && !back.fish && !back.list && back.overlay === '', JSON.stringify(back));
}

// The Particles card's `Skin`, with its colours and `Gloss` on the lines
// under it in the same column (spec `Proposed: one skin vocabulary for the
// Ball and the dots`, layout): the menu drives the dots' marble as the URL
// switches do; colours and Gloss grey out while `Plain` (colours also under
// `Glass`, showing `Palette colors`); `Rim %` greys out under a drawn skin.
const PARTICLE_SKIN_PROBE = `(() => {
  const card = document.querySelector('.hud__group--particles');
  const rowOf = (selector, start) => [...card.querySelectorAll(selector)]
    .find((row) => row.querySelector('span, label')?.textContent.startsWith(start));
  const skin = card.querySelector(':scope > .hud__skin-main > .hud__control--select:first-child');
  const color = card.querySelector(':scope > .hud__skin-main > .hud__control--select + .hud__control--select');
  const gloss = card.querySelector(':scope > .hud__skin-sub > .hud__toggle');
  const besideAndUnder = (skin, color, gloss) => {
    const a = skin?.querySelector('select')?.getBoundingClientRect();
    const b = color?.querySelector('select')?.getBoundingClientRect();
    const g = gloss?.getBoundingClientRect();
    return Boolean(a && b && g) && a.width > 0 && Math.abs(a.top - b.top) < 1 && b.left >= a.right
      && Math.abs(g.left - a.left) <= 6 && g.top >= a.bottom - 1;
  };
  const rim = rowOf('[data-section="particles.details"] .hud__control', 'Rim %');
  const glass = rowOf('[data-section="particles.details"] .hud__control', 'Glass');
  const overlay = (document.querySelector('.debug')?.textContent ?? '')
    .split('\\n').filter((line) => line.startsWith('particle_skin=')).join();
  return {
    skin: skin && { label: skin.querySelector('span').textContent, value: skin.querySelector('select').value,
      options: [...skin.querySelectorAll('option')].map((o) => o.textContent).join() },
    color: color && { label: color.querySelector('span').textContent, value: color.querySelector('select').value,
      disabled: color.querySelector('select').disabled,
      options: [...color.querySelectorAll('option')].map((o) => o.textContent).join() },
    gloss: gloss && { checked: gloss.querySelector('input').checked, disabled: gloss.querySelector('input').disabled },
    rimDisabled: rim?.querySelector('input')?.disabled ?? null,
    glass: glass && { text: glass.textContent.trim(), disabled: glass.querySelector('input').disabled },
    // The colours' select beside the design's, Gloss under the design's.
    aligned: besideAndUnder(skin, color, gloss),
    overlay,
  };
})()`;

async function checkParticleSkinRows(page, label) {
  const set = (start, value) => page.evaluate(`(() => {
    const card = document.querySelector('.hud__group--particles');
    const row = '${start}' === 'Skin color'
      ? card.querySelector(':scope > .hud__skin-main > .hud__control--select + .hud__control--select')
      : [...card.querySelectorAll('.hud__control--select')]
        .find((item) => item.querySelector('span')?.textContent.startsWith('${start}'));
    const select = row.querySelector('select');
    select.value = '${value}';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const clickGloss = () => page.evaluate(`(() => {
    document.querySelector('.hud__group--particles > .hud__skin-sub > .hud__toggle input').click();
  })()`);
  const probe = async () => {
    await sleep(400);
    return page.evaluate(PARTICLE_SKIN_PROBE);
  };
  // The card must show for the alignment to be measured. (On a phone the
  // tab row can sit under the close button, so the tab is clicked in code.)
  await page.evaluate(`document.querySelector('.hud__tab[data-tab="particles"]').click()`);
  const plain = await probe();
  check(`${label}: Particles Skin offers the Ball's skins; its colours and Gloss sit under it, greyed while Plain`,
    plain.skin?.value === 'off' && plain.skin.label === 'Skin'
      && plain.skin.options === "Plain,Glass,Swirl,Cat's eye,Onionskin,Granite,Marble stone,Pebble,Fur,Strobe" && plain.aligned
      && plain.color?.value === 'tint' && plain.color.disabled && plain.color.label === ''
      && plain.color.options === 'Palette colors,Own colors'
      && plain.gloss?.checked === true && plain.gloss.disabled
      && plain.rimDisabled === false && plain.overlay === '',
    JSON.stringify(plain));
  await set('Skin', 'swirl');
  const swirl = await probe();
  await set('Skin color', 'own');
  await clickGloss();
  const own = await probe();
  await set('Skin', 'glass');
  const glassOwn = await probe();
  check(`${label}: the menu's Skin, Skin color and Gloss draw the dots' marble (overlay); Rim % greys out`,
    /^particle_skin=swirl:tint texels=\d+ glass=30%$/.test(swirl.overlay)
      && !swirl.color.disabled && !swirl.gloss.disabled && swirl.rimDisabled === true
      && /^particle_skin=swirl:own gloss=off texels=\d+ glass=30%$/.test(own.overlay) && own.gloss.checked === false
      && glassOwn.color.value === 'tint' && glassOwn.color.disabled
      && /^particle_skin=glass:tint gloss=off texels=\d+ glass=30%$/.test(glassOwn.overlay),
    JSON.stringify({ swirl, own, glassOwn }));
  await set('Skin', 'onionskin');
  const onionskin = await probe();
  check(`${label}: Particles Glass is 30%, live on a marble with clear glass, greyed on Plain and Onionskin`,
    swirl.glass?.text === 'Glass30%' && !swirl.glass.disabled && !glassOwn.glass.disabled
      && plain.glass?.disabled === true && onionskin.glass.disabled && !onionskin.overlay.includes('glass='),
    JSON.stringify({ plain: plain.glass, swirl: swirl.glass, onionskin }));
  // Back to today's look, so the saved work does not carry a marble into
  // later checks.
  await set('Skin color', 'tint');
  await clickGloss();
  await set('Skin', 'off');
  const back = await probe();
  check(`${label}: Particles Skin back to Plain removes the marble`,
    back.overlay === '' && back.gloss.checked === true && back.color.value === 'tint', JSON.stringify(back));
  await checkFishSkinRows(page, label, set);
  await checkCrawlerRows(page, label, set);
  await page.evaluate(`document.querySelector('.hud__tab[data-tab="spin"]').click()`);
}

// `Shape` `Crawler` (spec `Proposed: the soft creatures in the app`): its
// own rows in place of the marble skin rows, every row on one line, the
// overlay names it; `Crawl` in `Details` shows its rows only while on.
const CRAWLER_PROBE = `(() => {
  const card = document.querySelector('.hud__group--particles');
  const shown = (element) => Boolean(element) && element.getClientRects().length > 0;
  const line = card.querySelector(':scope > .hud__crawler');
  const body = card.querySelector('.hud__crawler--details');
  const rows = [line, body].filter(Boolean).flatMap((block) => [...block.querySelectorAll('.hud__control, .hud__toggle')]);
  // The card's order: Shape first, its skin under it, Count after them.
  const order = [...card.children].map((child) => child.classList.contains('hud__crawler') ? 'crawler'
    : (child.querySelector('span')?.textContent ?? '').trim()).filter(Boolean);
  const nameOf = (row) => (row.querySelector('span')?.textContent ?? row.textContent).trim();
  const details = card.querySelector('[data-section="particles.details"]');
  if (details && 'open' in details) details.open = true;
  const crawlRow = [...card.querySelectorAll('.hud__subgroup-title')].find((item) => /^Crawl(?!er)/.test(item.textContent));
  const group = crawlRow?.closest('.hud__subgroup');
  const value = crawlRow?.querySelector('.hud__value');
  const turn = [...card.querySelectorAll('.hud__control')].find((item) => item.querySelector('span')?.textContent === 'Turn');
  const named = (name) => [...card.querySelectorAll('.hud__control')]
    .find((item) => (item.querySelector('span')?.textContent ?? '').startsWith(name));
  const help = body?.querySelector('.hud__help-link');
  return {
    line: shown(line),
    body: shown(body),
    // After the card's title: Shape first, the crawler rows before Count.
    shapeFirst: order[1] === 'Shape' && order.indexOf('crawler') > 1 && order.indexOf('crawler') < order.indexOf('Count'),
    helpSize: help ? parseFloat(getComputedStyle(help).fontSize) : null,
    helpText: help?.textContent ?? null,
    bodyFirst: body ? body.parentElement.firstElementChild === body : null,
    help: shown(help) ? help.getAttribute('href') : null,
    bodyWave: shown(named('Body wave')),
    // One row: the swing, and under \`Body\` the wave count or \`n/a\` beside it.
    sway: named('Sway') && (() => {
      const row = named('Sway');
      const [main, count] = row.querySelectorAll('select');
      const box = row.getBoundingClientRect();
      const inside = (element) => { const r = element.getBoundingClientRect(); return r.left >= box.left - 1 && r.right <= box.right + 1; };
      return {
        label: row.querySelector('span').textContent,
        value: main.value,
        disabled: main.disabled,
        shown: shown(row),
        count: shown(count) ? count.value : null,
        na: shown(row.querySelector('.hud__sway-na')),
        // Side by side, not on top of each other (a wide-screen rule once put both in one cell).
        oneLine: box.height < 48 && inside(main) && (!shown(count) || (inside(count)
          && main.getBoundingClientRect().right <= count.getBoundingClientRect().left + 1)),
        width: Math.round(main.getBoundingClientRect().width),
      };
    })(),
    marbles: shown(card.querySelector(':scope > .hud__skin-main')),
    rows: rows.filter(shown).map(nameOf).join(),
    heights: rows.filter(shown).map((row) => Math.round(row.getBoundingClientRect().height)).join(),
    oneLine: rows.filter(shown).every((row) => row.getBoundingClientRect().height < 48),
    skins: [...(line?.querySelectorAll('option') ?? [])].map((o) => o.textContent).join(),
    crawl: value?.textContent,
    crawlOneLine: Boolean(value) && value.scrollWidth <= value.clientWidth + 1 && value.getBoundingClientRect().height < 30,
    crawlRows: group ? [...group.querySelectorAll('.hud__control, .hud__toggle')]
      .filter((row) => shown(row) && !row.closest('.hud__subgroup-title')).map(nameOf).join() : null,
    turnDisabled: turn?.querySelector('select')?.disabled ?? null,
    scrollWidth: document.documentElement.scrollWidth - innerWidth,
    overlay: (document.querySelector('.debug')?.textContent ?? '')
      .split('\\n').filter((text) => text.startsWith('dots ')).join(),
  };
})()`;

async function checkCrawlerRows(page, label, set) {
  const card = '.hud__group--particles';
  const probe = async () => {
    await sleep(600);
    return page.evaluate(CRAWLER_PROBE);
  };
  const crawl = (value) => page.evaluate(`(() => {
    const input = [...document.querySelectorAll('${card} .hud__subgroup-title')]
      .find((item) => /^Crawl(?!er)/.test(item.textContent)).querySelector('input');
    input.value = '${value}';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const count = await page.evaluate(`[...document.querySelectorAll('${card} > .hud__control--select')]
    .find((row) => row.querySelector('span')?.textContent === 'Count').querySelector('select').value`);
  await set('Count', '30');
  const before = await probe();
  await set('Shape', 'crawler');
  const crawler = await probe();
  await crawl(20);
  const crawling = await probe();
  const pick = (name, value) => page.evaluate(`(() => {
    const row = [...document.querySelectorAll('${card} .hud__control')]
      .find((item) => (item.querySelector('span')?.textContent ?? '').startsWith('${name}'));
    const select = row.querySelector('select');
    select.value = '${value}';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  // `Skin` `Plain` takes the dot's colour controls; the other skins grey them.
  const colourRows = () => page.evaluate(`(() => {
    const rows = [...document.querySelectorAll('${card} .hud__control')];
    const off = (name) => rows.find((row) => (row.querySelector('span')?.textContent ?? '').startsWith(name))
      ?.querySelector('select, input')?.disabled;
    return { color: off('Color'), glow: off('Glow'), bright: off('Bright'), vivid: off('Vivid'), rim: off('Rim %') };
  })()`);
  const larvaColours = await colourRows();
  const crawlerSkin = (value) => page.evaluate(`(() => {
    const select = document.querySelector('${card} .hud__crawler:not(.hud__crawler--details) select');
    select.value = '${value}';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await crawlerSkin('plain');
  await sleep(400);
  const plainColours = await colourRows();
  const plain = await probe();
  await crawlerSkin('larva');
  check(`${label}: Skin Plain enables Color, Glow, Bright, Vivid and Rim %, greyed under Larva; the overlay names it`,
    Object.values(larvaColours).every((off) => off === true) && Object.values(plainColours).every((off) => off === false)
      && plain.overlay.includes('crawler=slender:plain'),
    JSON.stringify({ larvaColours, plainColours, overlay: plain.overlay }));
  await pick('Sway', 'body');
  const waved = await probe();
  await page.evaluate(`(() => {
    const select = document.querySelector('${card} select[aria-label="Sway waves"]');
    select.value = 'twoDeep';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const twoDeep = await probe();
  await pick('Build', 'stout');
  const stout = await probe();
  await pick('Build', 'slender');
  await crawl(0);
  const still = await probe();
  await pick('Sway', 'snake');
  const stillSwing = await probe();
  await pick('Sway', 'body');
  const back = await probe();
  await pick('Sway', 'off');
  const helpStatus = await page.evaluate(`fetch(${JSON.stringify(crawler.help ?? 'missing')}).then((r) => r.status + ':' + r.headers.get('content-type'), () => 'error')`);
  await crawl(0);
  await set('Shape', 'circle');
  await set('Count', count);
  const after = await probe();
  check(`${label}: Shape heads the card; Crawler has Skin and Pattern under it and Build, Squirm first in Details under a large Crawler help link; rows on one line; the overlay names it; Turn is greyed`,
    !before.line && !before.body && before.marbles && crawler.line && crawler.body && !crawler.marbles
      && crawler.rows === 'Skin,Pattern · snake only,Build,Squirm' && crawler.oneLine && crawler.bodyWave === false
      && crawler.shapeFirst && crawler.bodyFirst
      && crawler.helpText === 'Crawler help' && crawler.helpSize >= 14
      && crawler.skins === 'Plain,Larva,Parasite,Snake,Caterpillar,Plain,Stripes,Blotches'
      && crawler.turnDisabled === true && crawler.overlay.includes('crawler=slender:larva') && crawler.scrollWidth <= 0
      && !after.line && !after.body && after.marbles,
    JSON.stringify({ before, crawler, after }));
  check(`${label}: Crawl reads Off, then 20 px/s on one line, and shows Wander and Sharp turns only while on (Sway always)`,
    crawler.crawl === 'Off' && crawler.crawlRows === 'Sway' && crawling.crawl === '20 px/s' && crawling.crawlOneLine
      && crawling.crawlRows === 'Wander,Sharp turns,Sway,Pulse' && crawling.overlay.includes('crawl=20px/s,normal,turns=on,sway=off'),
    JSON.stringify({ crawler, crawling }));
  check(`${label}: one Sway row: Body shows the wave count beside it, n/a on Stout, the still wave with Crawl 0, no crawl for a swing; on one line; the overlay names it`,
    crawling.sway?.shown && crawling.sway.value === 'off' && crawling.sway.count === null && !crawling.sway.na
      && waved.sway?.value === 'body' && waved.sway.count === 'one' && !waved.sway.na && waved.sway.label === 'Sway'
      && waved.overlay.includes(':wave=one') && waved.overlay.includes('sway=body')
      && twoDeep.sway?.count === 'twoDeep' && twoDeep.overlay.includes(':wave=twoDeep')
      && stout.sway?.count === null && stout.sway.na && stout.sway.disabled === false
      && stout.overlay.includes('sway=body') && !stout.overlay.includes(':wave=')
      && still.sway?.shown && still.sway.count === 'twoDeep' && still.overlay.includes(':wave=twoDeep') && still.crawlRows === 'Sway'
      && stillSwing.sway?.label === 'Sway · no crawl' && stillSwing.sway.count === null && !stillSwing.overlay.includes(':wave=')
      && back.sway?.count === 'twoDeep' && back.sway.label === 'Sway'
      && [crawling, waved, twoDeep, stout, still, stillSwing].every((probe) => probe.sway.oneLine && probe.scrollWidth <= 0),
    JSON.stringify({ crawling: crawling.sway, waved: waved.sway, twoDeep: twoDeep.sway, stout: stout.sway, still: still.sway, stillSwing: stillSwing.sway, back: back.sway, overlays: [waved, stout, still].map((p) => p.overlay) }));
  check(`${label}: the Crawler row links to the help page, which loads`,
    crawler.help === 'crawler-help.html' && helpStatus.startsWith('200:text/html'),
    JSON.stringify({ help: crawler.help, helpStatus }));
}

// `Skin` while `Shape` is `Fish`: `Plain` or `Koi`, with the list of coats
// under `Koi` (spec `Koi skins for the Fish`, `Choosing the coats`).
const FISH_SKIN_PROBE = `(() => {
  const card = document.querySelector('.hud__group--particles');
  const shown = (element) => Boolean(element) && element.getClientRects().length > 0;
  const list = card.querySelector('.koi-picker');
  const color = [...card.querySelectorAll(':scope > .hud__control--select')]
    .find((row) => row.querySelector('span')?.textContent === 'Color');
  return {
    marbles: shown(card.querySelector(':scope > .hud__skin-main')),
    fish: shown(card.querySelector('.hud__fish-skin select')),
    options: [...card.querySelectorAll('.hud__fish-skin option')].map((o) => o.textContent).join(),
    list: shown(list),
    ticked: [...list.querySelectorAll('label')].filter((item) => item.querySelector('input').checked)
      .map((item) => item.textContent).join(),
    locked: list.querySelectorAll('input:disabled').length,
    markerOver: (() => {
      const marker = list.querySelector('.hud__pick')?.getBoundingClientRect();
      return Boolean(marker) && [...list.querySelectorAll('input')].some((box) => {
        const tick = box.getBoundingClientRect();
        return tick.width > 0 && tick.left < marker.right && tick.top < marker.bottom && tick.bottom > marker.top;
      });
    })(),
    cut: [...list.querySelectorAll('label')].filter((item) => item.scrollWidth > item.clientWidth).length,
    // Greyed right while nothing but the koi shows: no Rays, Trail or Afterglow.
    colorRight: color.querySelector('select').disabled === (shown(list) && ![...card.querySelectorAll('.hud__toggle')]
      .some((row) => ['Rays', 'Tail', 'Trail', 'Afterglow'].includes(row.textContent.trim()) && row.querySelector('input').checked)),
    ...Object.fromEntries([['turnTime', 'Turn time'], ['keel', 'Keel']].map(([key, name]) => [key, (() => {
      const details = card.querySelector('[data-section="particles.details"]');
      if (details && 'open' in details) details.open = true;
      const row = [...card.querySelectorAll('.hud__control')].find((item) => item.textContent.startsWith(name));
      const value = row?.querySelector('.hud__value');
      return row && { disabled: row.querySelector('input').disabled, text: value.textContent,
        oneLine: value.scrollWidth <= value.clientWidth + 1 && value.getBoundingClientRect().height < 30 };
    })()])),
    scrollWidth: document.documentElement.scrollWidth - innerWidth,
    overlay: (document.querySelector('.debug')?.textContent ?? '')
      .split('\\n').filter((line) => line.startsWith('fish_skin=')).join(),
  };
})()`;

async function checkFishSkinRows(page, label, set) {
  const card = '.hud__group--particles';
  const probe = async () => {
    await sleep(600);
    return page.evaluate(FISH_SKIN_PROBE);
  };
  const shape = await page.evaluate(`[...document.querySelectorAll('${card} > .hud__control--select')]
    .find((row) => row.querySelector('span')?.textContent === 'Shape').querySelector('select').value`);
  const fishSkin = (value) => page.evaluate(`(() => {
    const select = document.querySelector('${card} .hud__fish-skin select');
    select.value = '${value}';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  const tick = (name) => page.evaluate(`[...document.querySelectorAll('${card} .koi-picker label')]
    .find((item) => item.textContent === '${name}').querySelector('input').click()`);
  const before = await probe();
  await set('Shape', 'fish');
  const plain = await probe();
  await fishSkin('koi');
  const koi = await probe();
  for (const name of ['Wild carp', 'Kohaku', 'Showa', 'Gold']) {
    await tick(name);
  }
  const wild = await probe();
  check(`${label}: Fish has its own Skin, Plain by default; Koi opens the list and draws the ticked coats`,
    before.marbles && !before.fish && !before.list
      && !plain.marbles && plain.fish && plain.options === 'Plain,Koi' && !plain.list && plain.overlay === '' && plain.colorRight
      && koi.list && koi.ticked === 'Kohaku,Showa,Gold' && koi.locked === 0 && koi.colorRight
      && koi.overlay.startsWith('fish_skin=koi:kohaku,showa,ogon ')
      && wild.ticked === 'Wild carp' && wild.locked === 1 && wild.overlay.startsWith('fish_skin=koi:wild '),
    JSON.stringify({ before, plain, koi, wild }));
  check(`${label}: the koi list's names are whole, its pick marker is clear of the check boxes and the page does not scroll sideways`,
    koi.cut === 0 && !koi.markerOver && koi.scrollWidth <= 0, JSON.stringify(koi));
  check(`${label}: Turn time is 0.00 s, live on the Fish and greyed on the Circle, its value on one line`,
    plain.turnTime?.text === '0.00 s' && !plain.turnTime.disabled && plain.turnTime.oneLine && before.turnTime?.disabled === true,
    JSON.stringify({ shape, before: before.turnTime, plain: plain.turnTime }));
  const slide = (name, value) => page.evaluate(`(() => {
    const input = [...document.querySelectorAll('${card} .hud__control')]
      .find((item) => item.textContent.startsWith('${name}')).querySelector('input');
    input.value = '${value}';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await slide('Turn time', 1);
  await slide('Keel', 10);
  const keel = (await probe()).keel;
  await slide('Keel', 0);
  await slide('Turn time', 0);
  check(`${label}: Keel is greyed without a Turn time and reads 10.0 /s on one line with it`,
    plain.keel?.disabled === true && plain.keel.text === '0.0 /s' && keel.text === '10.0 /s' && !keel.disabled && keel.oneLine,
    JSON.stringify({ plain: plain.keel, keel }));
  // The dots' `Weave`: folds like the Ball's, and is greyed with the reason
  // above its limit.
  const weaveOf = async () => {
    await sleep(400);
    return page.evaluate(`(() => {
      const group = [...document.querySelectorAll('${card} .hud__subgroup')]
        .find((item) => item.querySelector('.hud__subgroup-title')?.textContent.startsWith('Weave'));
      const title = group.querySelector('.hud__subgroup-title');
      const rows = [...group.querySelectorAll('.hud__subgroup-body .hud__control')].filter((row) => row.getClientRects().length > 0);
      return { on: title.querySelector('input').checked, greyed: title.querySelector('input').disabled, title: title.textContent.trim(),
        titleHeight: Math.round(title.getBoundingClientRect().height), rows: rows.map((row) => row.textContent.trim()).join(),
        rowsGreyed: rows.every((row) => row.querySelector('input').disabled),
        oneLine: rows.every((row) => { const v = row.querySelector('.hud__value'); return v.scrollWidth <= v.clientWidth + 1 && v.getBoundingClientRect().height < 30; }) };
    })()`);
  };
  const clickWeave = () => page.evaluate(`[...document.querySelectorAll('${card} .hud__subgroup-title')]
    .find((item) => item.textContent.startsWith('Weave')).querySelector('input').click()`);
  const count = await page.evaluate(`[...document.querySelectorAll('${card} > .hud__control--select')]
    .find((row) => row.querySelector('span')?.textContent === 'Count').querySelector('select').value`);
  await set('Count', '100');
  const weaveOff = await weaveOf();
  await clickWeave();
  await slide('Agility', 600);
  const weaveOn = await weaveOf();
  await set('Count', '500');
  const weaveMany = await weaveOf();
  await set('Count', '100');
  await slide('Agility', 300);
  await clickWeave();
  await set('Count', count);
  check(`${label}: the dots' Weave is off by default, opens Agility and Sight, and is greyed with the reason above 300 dots`,
    !weaveOff.on && weaveOff.rows === '' && weaveOn.on && weaveOn.rows.includes('600°/s') && weaveOn.rows.includes('1.0 s')
      && weaveOn.oneLine && !weaveOn.rowsGreyed && weaveMany.greyed && weaveMany.rowsGreyed && weaveMany.title.includes('Count up to 300')
      && weaveMany.titleHeight <= weaveOn.titleHeight + 2,
    JSON.stringify({ weaveOff, weaveOn, weaveMany }));
  // Back to today's look, so the saved work does not carry koi on.
  for (const name of ['Kohaku', 'Showa', 'Gold', 'Wild carp']) {
    await tick(name);
  }
  await fishSkin('off');
  await set('Shape', shape);
  const back = await probe();
  check(`${label}: back on the first shape the marble Skin returns`,
    back.marbles && !back.fish && back.ticked === 'Kohaku,Showa,Gold' && back.overlay === '', JSON.stringify(back));
}

// Evaluates to `Spin Lab`'s bar and overlay.
const SPIN_LAB_PROBE = `(() => {
  const bar = document.querySelector('.lab-bar');
  const panel = document.querySelector('.lab-panel');
  const field = (text) => [...document.querySelectorAll('.lab-bar .lab-field, .lab-panel .lab-field')]
    .find((element) => element.querySelector('span')?.textContent === text);
  const panelRect = panel?.getBoundingClientRect();
  // Every control on the bar is at least 44 px high.
  const targets = [...(bar?.querySelectorAll('button, select, input') ?? [])]
    .map((element) => element.getBoundingClientRect().height);
  const overlay = (document.querySelector('.lab-overlay')?.textContent ?? '').split('\\n');
  const rect = bar?.getBoundingClientRect();
  return {
    input: field('Spin input')?.querySelector('select').value ?? null,
    turnBy: field('Turn by')?.querySelector('select').value ?? null,
    turnByDisabled: field('Turn by')?.querySelector('select').disabled ?? null,
    dots: field('Dots')?.querySelector('select').value ?? null,
    drive: field('Motor speed')?.querySelector('output').textContent ?? null,
    driveScale: [...(field('Motor speed')?.querySelectorAll('.hud__scale span') ?? [])].map((mark) => mark.textContent).join(','),
    torque: field('Torque')?.querySelector('output').textContent ?? null,
    press: field('Press strength')?.querySelector('output').textContent ?? null,
    pressDisabled: field('Press strength')?.classList.contains('is-disabled') ?? null,
    pressLine: overlay.find((line) => line.startsWith('wall_press=')) ?? '',
    buttons: [...(bar?.querySelectorAll('.lab-button') ?? [])]
      .map((button) => button.textContent + (button.getAttribute('aria-pressed') === 'true' ? '+' : '')).join(','),
    panelButtons: [...(panel?.querySelectorAll('.lab-button') ?? [])]
      .map((button) => button.textContent + (button.getAttribute('aria-pressed') === 'true' ? '+' : '')).join(','),
    barFields: [...(bar?.querySelectorAll('.lab-field') ?? [])].map((element) => element.querySelector('span')?.textContent).join(','),
    groups: [...(panel?.querySelectorAll('h2') ?? [])].map((heading) => heading.textContent).join(','),
    panelHidden: panel?.hidden ?? null,
    // Every value text in the panel on one line, inside the panel.
    panelValuesOneLine: [...(panel?.querySelectorAll('output') ?? [])].every((output) => {
      const box = output.getBoundingClientRect();
      return box.height < 26 && box.right <= (panelRect?.right ?? innerWidth) + 0.5;
    }),
    panelInside: panelRect && rect ? panelRect.top >= -0.5 && panelRect.left >= -0.5 && panelRect.right <= innerWidth + 0.5
      && panelRect.bottom <= rect.top + 0.5 && panelRect.height > 100 : false,
    smallestTarget: Math.min(...targets),
    barHeight: rect?.height ?? 0,
    ballLine: overlay.find((line) => line.startsWith('ball_radius=')) ?? '',
    differs: overlay.find((line) => line.startsWith('lab_vs_app ')) ?? '',
    first: overlay[0],
    build: overlay.some((line) => line.startsWith('build=')),
    lines: overlay.filter((line) => /^(spin_input|turn_by|motor|spin_drive|torque|dots)=/.test(line)).join(' | '),
    ballSpin: Number((overlay.find((line) => line.startsWith('ball_spin=')) ?? 'ball_spin=NaN').slice(10)),
    spinSound: field('Spin sound')?.querySelector('select').value ?? null,
    weight: field('Weight')?.querySelector('select').value ?? null,
    marks: field('N')?.querySelector('output').textContent ?? null,
    ratio: field('Pitch ratio')?.querySelector('output').textContent ?? null,
    spinLine: overlay.find((line) => line.startsWith('spin_sound=')) ?? '',
    barInside: rect ? rect.bottom <= innerHeight + 0.5 && rect.top > innerHeight / 2 : false,
    scrollWidth: document.documentElement.scrollWidth,
  };
})()`;

// `Spin Lab` (`spin-lab.html`): it starts with the URL's way, its bar sets
// the way and the motor, and the overlay names them with the build line.
// One error thrown inside the frame loop (by the overlay's own write, as the
// iPad's WebAssembly trap was): the loop pauses, the overlay keeps its text
// with the error under the build lines, and Reset brings the overlay back.
const INJECT_FRAME_ERROR = `(() => {
  const descriptor = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
  let armed = true;
  Object.defineProperty(Node.prototype, 'textContent', {
    configurable: true,
    get() { return descriptor.get.call(this); },
    set(value) {
      if (armed && this instanceof HTMLElement && (this.classList.contains('debug') || this.classList.contains('lab-overlay'))) {
        armed = false;
        throw new Error('smoke-injected frame error');
      }
      descriptor.set.call(this, value);
    },
  });
})()`;

async function runFrameLoopPause(page, url) {
  const read = (selector) => page.evaluate(`document.querySelector('${selector}')?.textContent ?? ''`);
  const pausedOk = (text, first) => {
    const lines = text.split('\n');
    const urlLine = lines.findIndex((line) => line.startsWith('url='));
    return lines[0] === first && lines[1].startsWith('build=') && urlLine > 0
      && lines[urlLine + 1].startsWith('frame_loop=paused t=')
      && lines[urlLine + 2] === 'error=Error: smoke-injected frame error'
      && (lines[urlLine + 3] ?? '').startsWith('at=');
  };

  await loadApp(page, `${url}?debug=1`, DESKTOP);
  await page.evaluate(INJECT_FRAME_ERROR);
  await sleep(300);
  const paused = await read('.debug');
  await sleep(300);
  const still = await read('.debug');
  check('main app: a frame-loop error shows on the overlay under the build lines',
    pausedOk(paused, 'dotping_debug') && still === paused,
    paused.split('\n').filter((line) => /^(frame_loop|error|at)=/.test(line)).join(' | '));
  await page.evaluate(`[...document.querySelectorAll('.hud__button')].find((button) => button.textContent === 'Reset').click()`);
  await sleep(400);
  const after = await read('.debug');
  check('main app: Reset clears the error and the overlay runs again',
    !after.includes('frame_loop=paused') && after.split('\n')[1].startsWith('build='), after.split('\n')[0]);

  await page.send('Page.navigate', { url: `${url}spin-lab.html` });
  await waitFor('Spin Lab overlay', () => page.evaluate(`Boolean(document.querySelector('.lab-overlay')?.textContent)`));
  await sleep(300);
  await page.evaluate(INJECT_FRAME_ERROR);
  await sleep(300);
  const labPaused = await read('.lab-overlay');
  check('Spin Lab: a frame-loop error shows on the overlay under the build lines',
    pausedOk(labPaused, 'spin lab'),
    labPaused.split('\n').filter((line) => /^(frame_loop|error|at)=/.test(line)).join(' | '));
  await page.evaluate(`[...document.querySelectorAll('.lab-button')].find((button) => button.textContent === 'Reset').click()`);
  await sleep(400);
  const labAfter = await read('.lab-overlay');
  check('Spin Lab: Reset restarts the loop', !labAfter.includes('frame_loop=paused') && labAfter.includes('fps='),
    labAfter.split('\n')[0]);
}

// `SMOKE_SHOT_DIR=<folder>`: also save the Lab's screens as PNG, to look at.
async function saveLabShot(page, name) {
  const folder = process.env.SMOKE_SHOT_DIR;
  if (!folder) {
    return;
  }
  const { mkdirSync, writeFileSync } = await import('node:fs');
  mkdirSync(folder, { recursive: true });
  const shot = await page.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${folder}/${name}.png`, Buffer.from(shot.data, 'base64'));
}

async function runSpinLab(page, url) {
  for (const viewport of [DESKTOP, PHONE]) {
    const label = viewport === DESKTOP ? 'Spin Lab desktop' : 'Spin Lab phone 360px';
    await page.send('Emulation.setDeviceMetricsOverride', viewport);
    await page.send('Page.navigate', { url: `${url}spin-lab.html?input=twist&turn=rub&dots=4` });
    await waitFor('Spin Lab canvas and bar', () => page.evaluate(
      `Boolean(document.querySelector('canvas') && document.querySelector('.lab-bar') && document.querySelector('.lab-overlay')?.textContent)`,
    ));
    await sleep(300);
    const start = await page.evaluate(SPIN_LAB_PROBE);
    await saveLabShot(page, `lab-${viewport === DESKTOP ? 'desktop' : 'phone'}-start`);
    check(`${label}: starts with the URL's way and dots; the bar holds Motor, Motor speed, Weight, Reset, Settings at 44 px; overlay has the build line and the Ball`,
      start.input === 'twist' && start.turnBy === 'rub' && start.turnByDisabled === false && start.dots === '4'
        && start.drive === 'off · 0' && start.torque === '1.00x' && start.first === 'spin lab' && start.build
        && start.lines === 'spin_input=twist | turn_by=rub | dots=4 swerve=on wall_friction=0.50'
        && start.buttons === 'Motor,Reset,Settings' && start.barFields === 'Motor speed,Weight'
        && start.panelHidden === true && start.groups === 'Hand,Ball,Field,Sound,Retrigger'
        && start.panelButtons === 'Close,Swerve+,Wall friction+,Sound+,Retrigger'
        && start.smallestTarget >= 44 && start.barHeight <= (viewport === DESKTOP ? 90 : 170)
        && start.ballLine === 'ball_radius=120 weight=100 spin_damping=0'
        && / particleCount=4\/200 /.test(start.differs) && / controlBallRadius=120\/60 /.test(start.differs)
        && / ballSpinDamping=0\/0\.5/.test(start.differs)
        && start.press === '1x' && start.pressDisabled === false && start.pressLine === 'wall_press=0.00 x1 grip=0.250'
        && start.spinSound === 'whirr' && start.weight === '100'
        && start.spinLine.startsWith('spin_sound=whirr N=120 f=0Hz wave=sawtooth+square ratio=1.250 mix=0.50'),
      JSON.stringify(start));
    await page.evaluate(`[...document.querySelectorAll('.lab-bar .lab-button')].find((button) => button.textContent === 'Settings').click()`);
    await page.evaluate(`(() => {
      const field = (text) => [...document.querySelectorAll('.lab-bar .lab-field, .lab-panel .lab-field')]
        .find((element) => element.querySelector('span')?.textContent === text);
      const input = field('Spin input').querySelector('select');
      input.value = 'pivot';
      input.dispatchEvent(new Event('change', { bubbles: true }));
      const drive = field('Motor speed').querySelector('input');
      drive.value = '100';
      drive.dispatchEvent(new Event('input', { bubbles: true }));
      [...document.querySelectorAll('.lab-panel .lab-button')].find((button) => button.textContent === 'Wall friction').click();
      [...document.querySelectorAll('.lab-bar .lab-button')].find((button) => button.textContent === 'Motor').click();
    })()`);
    await sleep(1500);
    const changed = await page.evaluate(SPIN_LAB_PROBE);
    await saveLabShot(page, `lab-${viewport === DESKTOP ? 'desktop' : 'phone'}-panel`);
    check(`${label}: Settings opens the panel on the bar; Pivot greys Turn by; Motor on and Motor speed spin the Ball up under L 0 R; wall friction off; bar fits`,
      changed.input === 'pivot' && changed.turnByDisabled === true && changed.drive === '1000 rpm' && changed.driveScale === 'L,0,R'
        && changed.ballSpin > 15 && changed.buttons === 'Motor+,Reset,Settings+'
        && changed.panelHidden === false && changed.panelInside && changed.panelValuesOneLine
        && changed.panelButtons === 'Close,Swerve+,Wall friction,Sound+,Retrigger' && changed.pressDisabled === true
        && changed.lines === 'spin_input=pivot | motor=on | spin_drive=104.72 | torque=1.00x | dots=4 swerve=on wall_friction=0.00'
        && changed.barInside && changed.scrollWidth <= viewport.width,
      JSON.stringify(changed));
    // The spin sound: its pitch follows the spin (N marks per turn), `Tone`
    // opens the tone row, and the bar still fits.
    await page.evaluate(`(() => {
      const field = (text) => [...document.querySelectorAll('.lab-panel .lab-field')]
        .find((element) => element.querySelector('span')?.textContent === text);
      const choice = field('Spin sound').querySelector('select');
      choice.value = 'hum';
      choice.dispatchEvent(new Event('change', { bubbles: true }));
      const ratio = field('Pitch ratio').querySelector('input');
      ratio.value = '258';
      ratio.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('.lab-group:last-child .lab-field--wide:last-child output').scrollIntoView({ block: 'center' });
    })()`);
    // A real click on the page (the Mix value) unlocks the sound.
    await click(page, '.lab-group:last-child .lab-field--wide:last-child output');
    await sleep(600);
    const sounding = await page.evaluate(SPIN_LAB_PROBE);
    const audioLine = await page.evaluate(`(document.querySelector('.lab-overlay')?.textContent ?? '').split('\\n').find((line) => line.startsWith('sound=')) ?? ''`);
    const level = Number((/ level=([\d.]+)/.exec(sounding.spinLine) ?? [])[1]);
    const pitch = Number((/ f=(\d+)Hz/.exec(sounding.spinLine) ?? [])[1]);
    const expected = (60 * sounding.ballSpin) / (2 * Math.PI);
    check(`${label}: Spin sound Hum follows the spin (N 60), centred in stereo; Pitch ratio stops on 3/2; bar fits`,
      sounding.spinSound === 'hum' && sounding.ratio === '1.50 · 5th' && sounding.panelValuesOneLine
        && sounding.marks === '60 / turn'
        && sounding.spinLine.startsWith('spin_sound=hum N=60 ') && sounding.spinLine.includes('ratio=1.500')
        && Math.abs(pitch - expected) < 0.05 * expected
        && (!audioLine.includes('audio=running') || level > 0.01)
        // The Lab follows this device's \`Output\` (Stereo by default): the
        // pivoting Ball stays in the middle.
        && (!audioLine.includes('audio=running') || / pan=0\.00$/.test(sounding.spinLine))
        && sounding.barInside && sounding.scrollWidth <= viewport.width,
      JSON.stringify({ ...sounding, pitch, expected, audioLine, level }));
    // The N slider off a named value: the choice reads Custom.
    await page.evaluate(`(() => {
      const field = [...document.querySelectorAll('.lab-panel .lab-field')]
        .find((element) => element.querySelector('span')?.textContent === 'N');
      const input = field.querySelector('input');
      input.value = '100';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(200);
    const custom = await page.evaluate(SPIN_LAB_PROBE);
    const customMarks = Number.parseInt(custom.marks ?? '', 10);
    check(`${label}: the N slider sets any N and the choice reads Custom`,
      custom.spinSound === 'custom' && customMarks === 9 && custom.spinLine.startsWith('spin_sound=custom N=9 '),
      JSON.stringify(custom));
    // Size, Spin damping and Press strength in the panel reach the Ball and
    // the overlay; Close folds the panel away.
    await page.evaluate(`(() => {
      const field = (text) => [...document.querySelectorAll('.lab-panel .lab-field')]
        .find((element) => element.querySelector('span')?.textContent === text);
      for (const [name, value] of [['Size', '60'], ['Spin damping', '0.5']]) {
        const select = field(name).querySelector('select');
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const press = field('Press strength').querySelector('input');
      press.value = '6';
      press.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('.lab-panel__head .lab-button').scrollIntoView({ block: 'center' });
    })()`);
    await click(page, '.lab-panel__head .lab-button');
    await sleep(200);
    const closed = await page.evaluate(SPIN_LAB_PROBE);
    check(`${label}: Size, Spin damping and Press strength show on the overlay; Close folds the panel`,
      closed.ballLine === 'ball_radius=60 weight=100 spin_damping=0.5' && closed.panelHidden === true
        && !closed.differs.includes('controlBallRadius=') && !closed.differs.includes('ballSpinDamping=')
        && closed.differs.includes(' wallPressStrength=3/1')
        && closed.press === '3x' && closed.pressLine === 'wall_press=0.00 x3 grip=0.000'
        && closed.buttons === 'Motor+,Reset,Settings',
      JSON.stringify(closed));
  }
  // The wall press: by force by default; `?wallpress=accel` (the press of
  // 2026-12-04) says so on the overlay.
  const wallLines = {};
  for (const search of ['', '?wallpress=accel', '?wallpress=off', '?press=2.5']) {
    await page.send('Page.navigate', { url: `${url}spin-lab.html${search}` });
    await waitFor('Spin Lab overlay', () => page.evaluate(`Boolean(document.querySelector('.lab-overlay')?.textContent)`));
    await sleep(300);
    wallLines[search || 'default'] = (await page.evaluate(`document.querySelector('.lab-overlay').textContent`))
      .match(/wall_press=[^\n|]*/)?.[0]?.trim();
  }
  check('Spin Lab: the overlay names the wall press (default, accel, off, ?press=)',
    wallLines.default === 'wall_press=0.00 x1 grip=0.250' && wallLines['?wallpress=accel'] === 'wall_press=0.00 x1 accel grip=0.250'
      && wallLines['?wallpress=off'] === 'wall_press=off' && wallLines['?press=2.5'] === 'wall_press=0.00 x2.5 grip=0.250',
    JSON.stringify(wallLines));
}

async function main() {
  const distIndex = path.join(workspaceRoot, 'dist', 'index.html');
  if (!existsSync(distIndex)) {
    console.error('dist/ is missing. Run `npm run build` first (or use `npm run smoke`).');
    process.exit(2);
  }
  const executable = findBrowser();
  if (!executable) {
    console.error('No Edge or Chrome found. Set SMOKE_BROWSER to a Chromium-based browser executable.');
    process.exit(2);
  }

  const server = await preview({
    root: workspaceRoot,
    logLevel: 'warn',
    preview: { host: '127.0.0.1', port: 4179, strictPort: false, open: false },
  });
  const url = server.resolvedUrls?.local?.[0];
  console.log(`Serving ${url} with ${path.basename(executable)}`);

  const browser = await launchBrowser(executable);
  let page = null;
  const pageErrors = [];
  try {
    page = await connectPage(browser.port);
    page.on('Runtime.exceptionThrown', (params) => {
      pageErrors.push(params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text);
    });
    page.on('Runtime.consoleAPICalled', (params) => {
      // The frame-loop pause check throws one error on purpose.
      const text = params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ');
      if (params.type === 'error' && !text.includes('smoke-injected')) {
        pageErrors.push(params.args.map((arg) => arg.value ?? arg.description ?? '').join(' '));
      }
    });
    await page.send('Runtime.enable');
    await page.send('Page.enable');

    await runDesktop(page, url);
    await runPhone(page, url);
    await runSettingsCards(page, url);
    await runWorkProtection(page, url);
    await runPresetMyPanel(page, url);
    await runMyPanelSnapshots(page, url);
    await runSnapCopyDiff(page, url);
    await runImportMerge(page, url);
    await runPresetStart(page, url);
    await runAutoBackup(page, url);
    await runAudioOutput(page, url);
    await runSpinSound(page, url);
    await runPresetSwitch(page, url);
    await runGravityCore(page, url);
    await runSpinCard(page, url);
    await runSpinSet(page, url);
    await runSpinInput(page, url);
    await runSpinLab(page, url);
    await runFrameLoopPause(page, url);

    await loadApp(page, `${url}?debug=1`, DESKTOP);
    const debugText = await page.evaluate(`document.querySelector('.debug')?.textContent ?? ''`);
    check('?debug=1: debug overlay shows diagnostics', debugText.split('\n').length > 3,
      debugText.split('\n')[0]);

    const benchGroupProbe = `[...document.querySelectorAll('optgroup')].some((group) => group.label === 'Perf Bench')`;
    check('?debug=1: no Perf Bench presets outside the perf profile', (await page.evaluate(benchGroupProbe)) === false);

    await loadApp(page, `${url}?dbg=perf&bench=B`, DESKTOP);
    const perfText = await waitFor('perf profile window', () => page.evaluate(`(() => {
      const text = document.querySelector('.debug')?.textContent ?? '';
      return text.includes('perf_frames=') ? text : null;
    })()`), 8000).catch(() => '');
    check('?dbg=perf: perf profile reports phase timings',
      perfText.includes('world_step_ms=') && perfText.includes('pixi_render_ms='),
      perfText.split('\n').find((line) => line.startsWith('fps=')) ?? 'no window summary');
    check('?dbg=perf&bench=B: bench B starts at 1000 dots',
      perfText.includes('\nbench=B\n') && perfText.includes('\ndots=1000\n'),
      perfText.split('\n').find((line) => line.startsWith('bench=')) ?? 'no bench line');
    check('?dbg=perf: Perf Bench presets are offered', (await page.evaluate(benchGroupProbe)) === true);

    // The dots' marble prototype (spec `Proposed: marble for the dots`): the
    // overlay names design and colour way, and the bench draws with it.
    const particleSkinLine = async (query) => {
      await loadApp(page, `${url}?${query}`, DESKTOP);
      return waitFor(`particle_skin for ${query}`, () => page.evaluate(`(() => {
        const text = document.querySelector('.debug')?.textContent ?? '';
        // Prefixed, since an empty answer (no line) would read as not ready.
        return text.includes('build=')
          ? 'lines:' + text.split('\\n').filter((line) => line.startsWith('particle_skin=')).join() : null;
      })()`), 8000).then((lines) => lines.slice('lines:'.length)).catch(() => 'timeout');
    };
    const skinLines = {
      swirl: await particleSkinLine('debug=1&fx=marbles&pskin=swirl'),
      catseyeOwn: await particleSkinLine('debug=1&fx=marbles&pskin=catseye&pskincolor=own'),
      star: await particleSkinLine('debug=1&fx=star&pskin=glass'),
      benchL: await particleSkinLine('dbg=perf&bench=L&pskin=glass&pskincolor=own'),
      strobeMarble: await particleSkinLine('debug=1&fx=marbles&pskin=strobe&pskincolor=marble'),
      noGloss: await particleSkinLine('debug=1&fx=marbles&pskin=swirl&pgloss=off'),
      off: await particleSkinLine('debug=1'),
    };
    // The pictures are painted at the size the dots are drawn, so the large
    // dots of `fx=marbles` get more texels than bench L's small ones.
    const texels = (line) => Number(/texels=(\d+)/.exec(line)?.[1] ?? 0);
    check('?pskin=: the overlay names the dots\' marble, its colour way, gloss, painted size, and when the shape hides it',
      /^particle_skin=swirl:tint texels=\d+ glass=30%$/.test(skinLines.swirl)
        && /^particle_skin=catseye:own texels=\d+ glass=30%$/.test(skinLines.catseyeOwn)
        && /^particle_skin=glass:tint texels=\d+ \(not drawn: star\)$/.test(skinLines.star)
        && /^particle_skin=glass:tint texels=\d+ glass=30%$/.test(skinLines.benchL)
        && /^particle_skin=strobe:own texels=\d+$/.test(skinLines.strobeMarble)
        && /^particle_skin=swirl:tint gloss=off texels=\d+ glass=30%$/.test(skinLines.noGloss)
        && texels(skinLines.swirl) > texels(skinLines.benchL)
        && skinLines.off === '',
      JSON.stringify(skinLines));
    // Recipe skins on the dots (spec `Proposed: recipe skins on the dots`):
    // several stones, a fixed draw with `?pseed=`, a new draw on each load
    // without it.
    const recipeLines = {
      fixed: await particleSkinLine('debug=1&fx=marbles&pskin=granite&pseed=7'),
      first: await particleSkinLine('debug=1&fx=crowd&pskin=pebble'),
      second: await particleSkinLine('debug=1&fx=crowd&pskin=pebble'),
    };
    const seedOf = (line) => /seed=(\d+)/.exec(line)?.[1] ?? null;
    check('?pskin=<recipe>: the dots show several stones; ?pseed= fixes the draw, a new load draws anew',
      /^particle_skin=recipe:granite variants=8 seed=7 texels=\d+ paint=\d+ms$/.test(recipeLines.fixed)
        && /^particle_skin=recipe:pebble variants=8 seed=\d+ texels=\d+ paint=\d+ms$/.test(recipeLines.first)
        && seedOf(recipeLines.first) !== null && seedOf(recipeLines.first) !== seedOf(recipeLines.second),
      JSON.stringify(recipeLines));
    check('no page exceptions or console errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
  } catch (error) {
    check('smoke run completed', false, error instanceof Error ? error.message : String(error));
  } finally {
    page?.close();
    await browser.close();
    await server.close();
  }

  const failed = results.filter((result) => !result.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed > 0 ? 1 : 0);
}

await main();
