// Headless measurements of the Ball's Gravity model (fade, full, core) on the
// test build. Run `npm test` once first (it builds `.test-build`), then:
//
//   node tools/gravity-model-measure.mjs spinner   # `Tama spinner test2` at 10 and 20 rad/s
//   node tools/gravity-model-measure.mjs gyupang   # `Gyu-Pang☆` at Gravity 100, small cores
//
// Spec: `Proposed: the Gravity model as preset settings`, `To measure before
// building`. Variants are given as settings: `gravityCore` (the Mode card's
// toggle) with `gravityCoreRadius`, `gravityContact: 'full'` (`?gc=full`)
// and `gravityApply` (auto | force | velocity).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import RAPIER from '@dimforge/rapier2d-compat';

import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';
import { normalizePresetSettings } from '../.test-build/sim/presets.js';
import { FACTORY_PRESET_DEFINITION_DATA } from '../.test-build/sim/factoryPresetData.js';

await RAPIER.init();

const here = path.dirname(fileURLToPath(import.meta.url));
const DT = 1 / 60;

function seeded(seed, run) {
  const random = Math.random;
  let s = seed;
  Math.random = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  try {
    return run();
  } finally {
    Math.random = random;
  }
}

function presetSettings(raw) {
  return { ...DEFAULT_SETTINGS, ...normalizePresetSettings(raw), physicalTargetFps: 1 };
}

const VARIANTS = {
  fade: {},
  full: { gravityContact: 'full' },
  'core94 force': { gravityCore: true, gravityCoreRadius: 94.3, gravityApply: 'force' },
  'core94 velocity': { gravityCore: true, gravityCoreRadius: 94.3 },
  'core200 force': { gravityCore: true, gravityCoreRadius: 200, gravityApply: 'force' },
  'core200 velocity': { gravityCore: true, gravityCoreRadius: 200 },
};

const fmt = (value, digits = 0) => value.toFixed(digits).padStart(7);

// `Tama spinner test2` (user preset, 2026-11-29): 10 dots of 28 on a Ball of
// 65 at Gravity 3.84. The Ball's spin is held each step. Reports, over the
// last 10 s of 40: the farthest dot from the Ball's surface, the mean gap,
// how fast the dots turn round the Ball (rad/s), and dot-wall hits.
function spinner() {
  const file = path.join(here, '../../../docs/user_data/dotping-current-preset-2026-11-29 Tama spinner test2.json');
  const preset = JSON.parse(fs.readFileSync(file, 'utf8')).presets[0];
  const { width, height } = preset.designViewport;
  console.log(`Tama spinner test2, field ${width} x ${height}, 6 seeds, 40 s, last 10 s`);
  console.log('spin  variant            stayed  farthest  mean gap  turn rad/s  wall hits/s');
  for (const spin of [10, 20]) {
    for (const [name, over] of Object.entries(VARIANTS)) {
      let stayed = 0;
      let farthest = 0;
      let gapSum = 0;
      let turnSum = 0;
      let wallHits = 0;
      let samples = 0;
      for (let seed = 1; seed <= 6; seed += 1) {
        const result = seeded(seed * 7919, () => {
          const settings = { ...presetSettings(preset.settings), ...over };
          const world = new DotpingPhysicsWorld(RAPIER, width, height, settings);
          world.controlBall.setTranslation({ x: width / 2, y: height / 2 }, true);
          for (let i = 0; i < 300; i += 1) world.step(DT);
          const contact = settings.controlBallRadius + settings.particleRadius;
          let far = 0;
          let gap = 0;
          let turn = 0;
          let walls = 0;
          let n = 0;
          for (let i = 0; i < 2400; i += 1) {
            world.controlBall.setAngvel(spin, true);
            const { impacts } = world.step(DT);
            if (i < 1800) continue;
            walls += impacts.filter((impact) => impact.kind === 'particle-wall').length;
            const c = world.controlBall.translation();
            const cv = world.controlBall.linvel();
            for (const dot of world.particles) {
              const p = dot.translation();
              const v = dot.linvel();
              const dx = p.x - c.x;
              const dy = p.y - c.y;
              const r = Math.hypot(dx, dy);
              far = Math.max(far, r - contact);
              gap += r - contact;
              turn += ((dx * (v.y - cv.y) - dy * (v.x - cv.x)) / (r * r));
              n += 1;
            }
          }
          return { far, gap: gap / n, turn: turn / n, walls: walls / 10 };
        });
        if (result.far < 2 * preset.settings.particleRadius && result.walls === 0) stayed += 1;
        farthest = Math.max(farthest, result.far);
        gapSum += result.gap;
        turnSum += result.turn;
        wallHits += result.walls;
        samples += 1;
      }
      console.log(`${String(spin).padStart(4)}  ${name.padEnd(17)} ${fmt(stayed)}  ${fmt(farthest)}  ${fmt(gapSum / samples, 1)}  ${fmt(turnSum / samples, 2)}  ${fmt(wallHits / samples, 1)}`);
    }
  }
}

// `Gyu-Pang☆` (factory): Ball 2, 200 dots of 12, Gravity 100. The Ball is
// held at the centre: 6 s to settle, 4 s still, then 4 s stirred in a
// circle of 60 px at 1.5 turns per second. Reports per phase: RMS and peak
// dot speed, Ball-dot and dot-dot hits/s, dot-dot energy/s, mean distance.
function gyupang() {
  const preset = FACTORY_PRESET_DEFINITION_DATA.find((entry) => entry.name === 'Gyu-Pang☆');
  const { width, height } = preset.designViewport;
  const variants = {
    fade: {},
    ...Object.fromEntries([10, 30, 50, 70, 94.3, 200].map((core) => [
      `core${core} velocity`,
      { gravityCore: true, gravityCoreRadius: core },
    ])),
  };
  console.log(`Gyu-Pang☆, field ${width} x ${height}, Gravity 100, 3 seeds`);
  console.log('phase  variant               rms px/s  peak px/s  ball hits/s  dot hits/s  dot energy/s  mean dist');
  for (const [name, over] of Object.entries(variants)) {
    const phases = { still: [], stir: [] };
    for (let seed = 1; seed <= 3; seed += 1) {
      seeded(seed * 104729, () => {
        const settings = { ...presetSettings(preset.settings), ...over };
        const world = new DotpingPhysicsWorld(RAPIER, width, height, settings);
        const cx = width / 2;
        const cy = height / 2;
        world.controlBall.setTranslation({ x: cx, y: cy }, true);
        for (let i = 0; i < 360; i += 1) {
          world.setPointer(true, cx, cy);
          world.step(DT);
        }
        for (const phase of ['still', 'stir']) {
          let sq = 0;
          let peak = 0;
          let ballHits = 0;
          let dotHits = 0;
          let dotEnergy = 0;
          let dist = 0;
          let n = 0;
          for (let i = 0; i < 240; i += 1) {
            const angle = phase === 'stir' ? (i * DT) * 1.5 * 2 * Math.PI : 0;
            const px = cx + (phase === 'stir' ? 60 * Math.cos(angle) : 0);
            const py = cy + (phase === 'stir' ? 60 * Math.sin(angle) : 0);
            world.setPointer(true, px, py);
            const { impacts } = world.step(DT);
            for (const impact of impacts) {
              if (impact.kind === 'ball-particle') ballHits += 1;
              if (impact.kind === 'particle-particle') {
                dotHits += 1;
                dotEnergy += impact.energy;
              }
            }
            const c = world.controlBall.translation();
            for (const dot of world.particles) {
              const v = dot.linvel();
              const p = dot.translation();
              const speed = Math.hypot(v.x, v.y);
              sq += speed * speed;
              peak = Math.max(peak, speed);
              dist += Math.hypot(p.x - c.x, p.y - c.y);
              n += 1;
            }
          }
          phases[phase].push({
            rms: Math.sqrt(sq / n), peak, ballHits: ballHits / 4, dotHits: dotHits / 4,
            dotEnergy: dotEnergy / 4, dist: dist / n,
          });
        }
      });
    }
    for (const [phase, runs] of Object.entries(phases)) {
      const mean = (key) => runs.reduce((sum, run) => sum + run[key], 0) / runs.length;
      const peak = Math.max(...runs.map((run) => run.peak));
      console.log(`${phase.padEnd(5)}  ${name.padEnd(20)} ${fmt(mean('rms'))}  ${fmt(peak)}  ${fmt(mean('ballHits'))}  ${fmt(mean('dotHits'))}  ${fmt(mean('dotEnergy'))}  ${fmt(mean('dist'))}`);
    }
  }
}

const which = process.argv[2] ?? 'all';
if (which === 'spinner' || which === 'all') spinner();
if (which === 'gyupang' || which === 'all') gyupang();
