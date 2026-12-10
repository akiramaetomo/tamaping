// Pictures of the code-drawn Ball skins (marbles, strobe disc) on their own,
// for judging a skin's form before it is seen in the crowd (spec `Proposed:
// the look of the Ball and dots: marble`). Uses the `src/render` modules
// directly, so it needs Node's type stripping:
//
//   node --experimental-strip-types tools/marble-shots.mjs --out <dir> [--size 240]
//
// Writes `<name>.png` per skin: the ground, the pattern and the light laid
// as in the app, on the table's colour and a few dots; the pattern turned by
// 0, 60 and 120 degrees, then (marbles) the spin-blurred copies for 8, 21
// and 42 rad/s. `--size` is the Ball's diameter in px (240 is radius 60 at
// DPR 2).

import { mkdir, writeFile } from 'node:fs/promises';
import { register } from 'node:module';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

// The sources import each other without extensions; see `ts-resolve.mjs`.
register('./ts-resolve.mjs', import.meta.url);
const { MARBLE_NAMES, marblePictures } = await import('../src/render/marble.ts');
const { strobePictures } = await import('../src/render/strobeDisc.ts');
const { RECIPE_SKINS, RECIPE_SKIN_NAMES, recipePictures } = await import('../src/render/recipeSkin.ts');
const { SPIN_BLUR_ARCS, SPIN_BLUR_SHUTTER, spinBlurIndex, spinBlurLevels } = await import('../src/render/spinBlur.ts');

const TABLE = [5, 7, 11];
const TURNS = [0, 60, 120];
const BLUR_SPINS = [8, 21, 42];
const STEP = 1 / 60;

const options = parseArgs(process.argv.slice(2));
await mkdir(options.out, { recursive: true });

const skins = [
  ...MARBLE_NAMES.map((name) => [name, marblePictures(name), true]),
  ['strobe', strobePictures(), false],
  ...RECIPE_SKIN_NAMES.map((name) => [`recipe-${name}`, recipePictures(RECIPE_SKINS[name]), true]),
].filter(([name]) => !options.only || name.includes(options.only));

for (const [name, pictures, blurs] of skins) {
  const levels = blurs ? spinBlurLevels(pictures.pattern) : [];
  const ball = options.size;
  // Each cell shows 1.5 Ball diameters, room for the shadow.
  const cell = Math.round(ball * 1.5);
  const panels = [
    ...TURNS.map((degrees) => ({ pattern: pictures.pattern, rotation: (degrees * Math.PI) / 180 })),
    ...(blurs
      ? BLUR_SPINS.map((spin) => ({ pattern: levels[spinBlurIndex(spin * STEP * SPIN_BLUR_SHUTTER)], rotation: 0 }))
      : []),
  ];
  const gap = 8;
  const width = panels.length * cell + (panels.length + 1) * gap;
  const height = cell + 2 * gap;
  const image = new Float64Array(width * height * 3);
  for (let index = 0; index < width * height; index += 1) {
    image.set(TABLE, index * 3);
  }
  panels.forEach((panel, slot) => {
    const cx = gap + slot * (cell + gap) + cell / 2;
    const cy = gap + cell / 2;
    dots(image, width, cx, cy, ball / 2);
    stamp(image, width, cx, cy, ball / 2, pictures.ground, 0);
    stamp(image, width, cx, cy, ball / 2, panel.pattern, panel.rotation);
    stamp(image, width, cx, cy, ball / 2, pictures.light, 0);
  });
  const file = path.join(options.out, `${name}.png`);
  await writeFile(file, png(width, height, image));
  console.log(file);
}
console.log(`blur arcs: ${SPIN_BLUR_ARCS.join(', ')}`);

function parseArgs(args) {
  const result = { out: null, size: 240 };
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '--out') {
      result.out = args[++index];
    } else if (args[index] === '--size') {
      result.size = Number(args[++index]);
    } else if (args[index] === '--only') {
      result.only = args[++index];
    }
  }
  if (!result.out) {
    console.error('Usage: node --experimental-strip-types tools/marble-shots.mjs --out <dir> [--size 240] [--only <name part>]');
    process.exit(2);
  }
  return result;
}

// A few blue dots near the lower right, where the shadow falls.
function dots(image, width, cx, cy, radius) {
  const spots = [[0.95, 0.55], [0.7, 1.05], [1.2, 0.95], [-1.15, -0.3]];
  for (const [dx, dy] of spots) {
    const x0 = cx + dx * radius;
    const y0 = cy + dy * radius;
    const r = radius * 0.2;
    for (let y = Math.floor(y0 - r); y <= y0 + r; y += 1) {
      for (let x = Math.floor(x0 - r); x <= x0 + r; x += 1) {
        if (Math.hypot(x + 0.5 - x0, y + 0.5 - y0) <= r) {
          image.set([60, 70, 210], (y * width + x) * 3);
        }
      }
    }
  }
}

// Lays a square RGBA picture, its disc `discRadius` texels in radius scaled
// to `radius` px and turned by `rotation`, centred at (cx, cy) (4 x 4 samples
// per pixel).
function stamp(image, width, cx, cy, radius, picture, rotation) {
  const { size, rgba } = picture;
  const scale = picture.discRadius / radius;
  const reach = (size / 2) / scale;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const samples = 4;
  for (let y = Math.floor(cy - reach); y < cy + reach; y += 1) {
    for (let x = Math.floor(cx - reach); x < cx + reach; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const u = x + (sx + 0.5) / samples - cx;
          const v = y + (sy + 0.5) / samples - cy;
          const column = Math.floor((cos * u + sin * v) * scale + size / 2);
          const row = Math.floor((-sin * u + cos * v) * scale + size / 2);
          if (column < 0 || row < 0 || column >= size || row >= size) {
            continue;
          }
          const index = (row * size + column) * 4;
          const alpha = rgba[index + 3] / 255;
          r += rgba[index] * alpha;
          g += rgba[index + 1] * alpha;
          b += rgba[index + 2] * alpha;
          a += alpha;
        }
      }
      const count = samples * samples;
      const coverage = a / count;
      if (coverage <= 0) {
        continue;
      }
      const target = (y * width + x) * 3;
      image[target] = r / count + image[target] * (1 - coverage);
      image[target + 1] = g / count + image[target + 1] * (1 - coverage);
      image[target + 2] = b / count + image[target + 2] * (1 - coverage);
    }
  }
}

function png(width, height, image) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width * 3; x += 1) {
      raw[y * (width * 3 + 1) + 1 + x] = Math.max(0, Math.min(255, Math.round(image[y * width * 3 + x])));
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return ~crc >>> 0;
}
