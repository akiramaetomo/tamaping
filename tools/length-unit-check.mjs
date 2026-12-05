// Compares Rapier `lengthUnit` values (`?lu=`) on the same seeded scenes.
// Runs headless in Node on the real Rapier build (see docs/testing-guide.md
// for the `.test-build` this reads). Rapier scales its length tolerances by
// `lengthUnit`: the penetration it leaves alone, the distance at which it
// starts predictive contacts, and the speed below which a body may sleep.
// This world uses 1 unit = 1 px, so the default `1` makes them tiny.
//
//   npm test                      # builds .test-build
//   node tools/length-unit-check.mjs [--units 1,3,10,30,100] [--seeds 3]
//
// Per scene and unit it prints the mean±sd over seeds, in the measure window:
//   sleeping     share of dots Rapier has put to sleep
//   mean_speed   mean dot speed (px/s)
//   max_overlap  deepest dot-dot overlap (px)
//   deep_pairs   dot pairs overlapping by more than half a radius
//   max_wall_pen deepest dot surface past a wall (px)
//   impacts_s    impact events per second (each one may sound)
//   energy_s     summed impact energy per second (how loud the crowd is)
//   step_ms      mean wall-clock time of one physics step

import RAPIER from '@dimforge/rapier2d-compat';
import { DEFAULT_SETTINGS } from '../.test-build/sim/settings.js';
import { DotpingPhysicsWorld } from '../.test-build/sim/physicsWorld.js';

const WIDTH = 360;
const HEIGHT = 800;
const DT = 1 / 60;
const OVERLAP_SAMPLE_EVERY = 10;

const options = parseArgs(process.argv.slice(2));

// Only `Physical collision` dots are moved by Rapier; in `Independent
// overlap` the TS engine moves them, so `lengthUnit` reaches only the Ball.
// Gravity and Anti-gravity wake every dot each step (`setLinvel(..., true)`),
// so sleeping can only show without them.
const SCENES = [
  {
    // Bench D: Physical, Gravity 1, 1000 dots of radius 4, Ball held centred.
    name: 'benchD-gathered',
    settings: {
      collisionMode: 'collision-physical',
      gravityMode: 'gravity',
      gravityStrength: 1,
      particleCount: 1000,
      particleRadius: 4,
    },
    pointer: { x: WIDTH / 2, y: HEIGHT / 2 },
    settle: 10,
    measure: 3,
  },
  {
    // Bench E: as D with Gravity 3 and 2000 dots, the dense crowd.
    name: 'benchE-crowd',
    settings: {
      collisionMode: 'collision-physical',
      gravityMode: 'gravity',
      gravityStrength: 3,
      particleCount: 2000,
      particleRadius: 4,
    },
    pointer: { x: WIDTH / 2, y: HEIGHT / 2 },
    settle: 10,
    measure: 3,
  },
  {
    // The default scene: Physical, no force, 500 dots, almost no damping.
    name: 'default-free',
    settings: {},
    pointer: null,
    settle: 30,
    measure: 10,
  },
  {
    // The default scene with damping, so dots slow down to sleeping speeds.
    name: 'damped-free',
    settings: { particleLinearDamping: 1 },
    pointer: null,
    settle: 10,
    measure: 5,
  },
];

await RAPIER.init();

for (const scene of SCENES) {
  console.log(`----- ${scene.name} (settle ${scene.settle} s, measure ${scene.measure} s)`);
  for (const unit of options.units) {
    const results = [];
    for (let seed = 1; seed <= options.seeds; seed += 1) {
      results.push(runScene(scene, unit, seed));
    }
    const field = (key, digits) => meanAndSd(results.map((result) => result[key]), digits);
    console.log(
      [
        `lu=${String(unit).padEnd(4)}`,
        `sleeping=${field('sleeping', 3)}`,
        `mean_speed=${field('meanSpeed', 1)}`,
        `max_overlap=${field('maxOverlap', 3)}`,
        `deep_pairs=${field('deepPairs', 1)}`,
        `max_wall_pen=${field('maxWallPenetration', 3)}`,
        `impacts_s=${field('impactsPerSecond', 1)}`,
        `energy_s=${field('energyPerSecond', 1)}`,
        `step_ms=${field('stepMs', 2)}`,
      ].join(' '),
    );
  }
}

function runScene(scene, unit, seed) {
  const restoreRandom = seedRandom(seed);
  const settings = { ...DEFAULT_SETTINGS, ...scene.settings, rapierLengthUnit: unit };
  const world = new DotpingPhysicsWorld(RAPIER, WIDTH, HEIGHT, settings);
  restoreRandom();

  const radius = settings.particleRadius;
  const settleSteps = Math.round(scene.settle / DT);
  const measureSteps = Math.round(scene.measure / DT);
  let sleepingSamples = 0;
  let speedSum = 0;
  let dotSamples = 0;
  let maxOverlap = 0;
  let deepPairs = 0;
  let overlapSamples = 0;
  let maxWallPenetration = 0;
  let impacts = 0;
  let energy = 0;
  let stepMs = 0;

  if (scene.pointer) {
    world.setPointer(true, scene.pointer.x, scene.pointer.y);
  }
  for (let step = 0; step < settleSteps + measureSteps; step += 1) {
    const started = performance.now();
    const result = world.step(DT);
    const elapsed = performance.now() - started;
    if (step < settleSteps) {
      continue;
    }

    stepMs += elapsed;
    impacts += result.impacts.length;
    for (const impact of result.impacts) {
      energy += impact.energy;
    }
    // `particles` is private in TS; the probe reads the Rapier bodies directly.
    for (const body of world.particles) {
      if (body.isSleeping()) {
        sleepingSamples += 1;
      }
    }
    const { particles } = world.snapshot();
    for (const dot of particles) {
      speedSum += dot.speed;
      dotSamples += 1;
      const wallGap = Math.min(dot.x, dot.y, WIDTH - dot.x, HEIGHT - dot.y) - radius;
      maxWallPenetration = Math.max(maxWallPenetration, -wallGap);
    }
    if (step % OVERLAP_SAMPLE_EVERY === 0) {
      const overlap = overlapStats(particles, radius);
      maxOverlap = Math.max(maxOverlap, overlap.deepest);
      deepPairs += overlap.deepPairs;
      overlapSamples += 1;
    }
  }

  return {
    sleeping: dotSamples > 0 ? sleepingSamples / dotSamples : 0,
    meanSpeed: dotSamples > 0 ? speedSum / dotSamples : 0,
    maxOverlap,
    deepPairs: overlapSamples > 0 ? deepPairs / overlapSamples : 0,
    maxWallPenetration,
    impactsPerSecond: impacts / scene.measure,
    energyPerSecond: energy / scene.measure,
    stepMs: stepMs / measureSteps,
  };
}

function meanAndSd(values, digits) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return `${mean.toFixed(digits)}±${Math.sqrt(variance).toFixed(digits)}`;
}

function overlapStats(particles, radius) {
  const cell = radius * 2;
  const grid = new Map();
  let deepest = 0;
  let deepPairs = 0;
  for (const dot of particles) {
    const cx = Math.floor(dot.x / cell);
    const cy = Math.floor(dot.y / cell);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (const other of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          const overlap = radius * 2 - Math.hypot(dot.x - other.x, dot.y - other.y);
          deepest = Math.max(deepest, overlap);
          if (overlap > radius / 2) {
            deepPairs += 1;
          }
        }
      }
    }
    const key = `${cx},${cy}`;
    grid.set(key, [...(grid.get(key) ?? []), dot]);
  }
  return { deepest, deepPairs };
}

// mulberry32; returns a function that restores the original `Math.random`.
function seedRandom(seed) {
  const original = Math.random;
  let state = seed >>> 0;
  Math.random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => {
    Math.random = original;
  };
}

function parseArgs(args) {
  const parsed = { units: [1, 3, 10, 30, 100], seeds: 3 };
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index + 1];
    switch (args[index]) {
      case '--units':
        parsed.units = value.split(',').map(Number);
        index += 1;
        break;
      case '--seeds':
        parsed.seeds = Number(value);
        index += 1;
        break;
      default:
        throw new Error(`Unknown option: ${args[index]}`);
    }
  }
  return parsed;
}
