// Screenshots of the two-finger ways to spin the Ball (`Spin & Flick`,
// `Twist`) with real touch events, for checking the grip ring and the spin by
// eye before a device check. Serves `dist/` with `vite preview` and drives an
// installed Edge or Chrome headless over the DevTools protocol, in a phone
// viewport with touch.
//
//   npm run build
//   node tools/spin-input-shots.mjs --out <dir> [--query "fx=flick"] [--rate 6]
//   node tools/spin-input-shots.mjs --out <dir> --lab [--query "input=twist&turn=rub"]
//   node tools/spin-input-shots.mjs --out <dir> --lab --press 30
//
// Without `--lab` it opens the main app (`?debug=1&` + query; `fx=flick` is
// `Spin by hand`). With `--lab` it opens `Spin Lab` (`spin-lab.html?` +
// query, default `input=flick`), where every way can be chosen.
//
// Finger 1 presses the screen centre and holds (the Ball comes to it). Finger
// 2 lands 50 CSS px to the right, inside the grip ring, and circles: about
// the Ball (`flick`) or, with finger 1, about their midpoint (`twist`), at
// `--rate` rad/s for one second. Then finger 2 lifts, and finger 1 throws
// upward. Writes `held.png`, `turning.png`, `kept.png`, `thrown.png` and
// prints the overlay's spin lines after each.
//
// `--press <px>`: instead of throwing, finger 1 carries the spinning Ball to
// the left wall and stops <px> CSS px from the screen's left edge (the
// smaller, the harder the press), prints the overlay every 0.2 s for 1.2 s
// and writes `pressed.png` (spec `Proposed: a held Ball pressed on a wall`).

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { connectPage, findBrowser, launchBrowser, sleep, waitFor } from './cdpBrowser.mjs';

const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };

function parseArgs(args) {
  const result = { out: null, query: null, rate: 6, lab: false, press: null };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--out') {
      result.out = args[++index];
    } else if (args[index] === '--query') {
      result.query = args[++index];
    } else if (args[index] === '--rate') {
      result.rate = Number(args[++index]);
    } else if (args[index] === '--press') {
      result.press = Number(args[++index]);
    } else if (args[index] === '--lab') {
      result.lab = true;
    }
  }
  if (!result.out) {
    console.error('Usage: node tools/spin-input-shots.mjs --out <dir> [--lab] [--query "input=twist"] [--rate 6]');
    process.exit(2);
  }
  result.query ??= result.lab ? 'input=flick' : 'fx=flick';
  return result;
}

const options = parseArgs(process.argv.slice(2));

async function main() {
  const executable = findBrowser();
  if (!executable) {
    console.error('No Edge or Chrome found. Set SMOKE_BROWSER to a Chromium-based browser executable.');
    process.exit(2);
  }
  await mkdir(options.out, { recursive: true });
  const server = await preview({
    root: workspaceRoot,
    logLevel: 'warn',
    preview: { host: '127.0.0.1', port: 4182, strictPort: false, open: false },
  });
  const base = server.resolvedUrls?.local?.[0];
  const url = options.lab ? `${base}spin-lab.html?${options.query}` : `${base}?debug=1&${options.query}`;
  const browser = await launchBrowser(executable);
  const errors = [];
  let page = null;
  try {
    page = await connectPage(browser.port);
    page.on('Runtime.exceptionThrown', (params) => {
      errors.push(params.exceptionDetails?.exception?.description ?? params.exceptionDetails?.text);
    });
    await page.send('Runtime.enable');
    await page.send('Page.enable');
    await page.send('Emulation.setDeviceMetricsOverride', PHONE);
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await page.send('Page.navigate', { url });
    await waitFor('app canvas', () => page.evaluate(`Boolean(document.querySelector('canvas'))`));
    await sleep(1500);

    const rect = await page.evaluate(
      `JSON.stringify(document.querySelector('canvas').getBoundingClientRect())`,
    );
    const box = JSON.parse(rect);
    const centre = { x: box.left + box.width / 2, y: box.top + box.height * 0.6 };
    const twist = /twist/.test(options.query);
    const touch = (type, points) => page.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((point, id) => ({ x: point.x, y: point.y, id: point.id ?? id })),
    });
    // The overlay is read before the screenshot, which takes long enough to
    // pause the fingers.
    const overlay = async (name) => {
      const debug = await page.evaluate(`document.querySelector('.debug, .lab-overlay')?.textContent ?? ''`);
      const lines = debug.split('\n').filter((line) => /^(spin_input|turn_by|spin_drive|ball_spin|wall_press|fps|max_dot_speed|out_of_bounds_dots)=/.test(line));
      console.log(`${name}: ${lines.join(' ')}`);
    };
    const shoot = async (name) => {
      await overlay(name);
      const shot = await page.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(path.join(options.out, `${name}.png`), Buffer.from(shot.data, 'base64'));
    };

    const first = { ...centre, id: 1 };
    await touch('touchStart', [first]);
    for (let index = 0; index < 20; index += 1) {
      await touch('touchMove', [first]);
      await sleep(16);
    }
    await shoot('held');

    // Finger 2 lands 50 CSS px to the right and circles. The angle follows
    // real time: a CDP round trip makes each move slower than a frame.
    const arm = 50;
    const pivot = twist ? { x: centre.x + arm / 2, y: centre.y } : centre;
    const radius = twist ? arm / 2 : arm;
    const pair = (seconds) => {
      const angle = options.rate * seconds;
      const second = { x: pivot.x + radius * Math.cos(angle), y: pivot.y + radius * Math.sin(angle), id: 2 };
      const firstNow = twist
        ? { x: pivot.x - radius * Math.cos(angle), y: pivot.y - radius * Math.sin(angle), id: 1 }
        : first;
      return [firstNow, second];
    };
    await touch('touchStart', pair(0));
    const startedAt = performance.now();
    const elapsed = () => (performance.now() - startedAt) / 1000;
    let moves = 0;
    while (elapsed() < 1) {
      await touch('touchMove', pair(elapsed()));
      moves += 1;
    }
    await overlay('turning');
    const turnedFor = elapsed();
    console.log(`finger: ${options.rate} rad/s, one move per ${((turnedFor * 1000) / moves).toFixed(0)} ms`);
    // CDP's touchEnd lists the points that lift.
    const [firstAfter, secondAfter] = pair(turnedFor);
    await touch('touchEnd', [secondAfter]);
    for (let index = 0; index < 3; index += 1) {
      await touch('touchMove', [firstAfter]);
    }
    await shoot('kept');

    if (options.press !== null && Number.isFinite(options.press)) {
      const goalX = box.left + options.press;
      const steps = 12;
      for (let step = 1; step <= steps; step += 1) {
        const x = firstAfter.x + ((goalX - firstAfter.x) * step) / steps;
        await touch('touchMove', [{ x, y: firstAfter.y, id: 1 }]);
        await sleep(16);
      }
      const pressStarted = performance.now();
      let next = 0;
      while (performance.now() - pressStarted < 1200) {
        await touch('touchMove', [{ x: goalX, y: firstAfter.y, id: 1 }]);
        if (performance.now() - pressStarted >= next) {
          await overlay(`pressed ${(next / 1000).toFixed(1)} s`);
          next += 200;
        }
        await sleep(16);
      }
      await shoot('pressed');
      await touch('touchEnd', [{ x: goalX, y: firstAfter.y, id: 1 }]);
      return;
    }

    for (let step = 1; step <= 8; step += 1) {
      await touch('touchMove', [{ x: firstAfter.x, y: firstAfter.y - step * 12, id: 1 }]);
      await sleep(16);
    }
    await touch('touchEnd', [{ x: firstAfter.x, y: firstAfter.y - 8 * 12, id: 1 }]);
    await sleep(250);
    await shoot('thrown');
  } finally {
    page?.close();
    await browser.close();
    await server.close();
  }
  console.log(errors.length ? `page errors:\n${errors.join('\n')}` : 'no page errors');
}

await main();
