import { Buffer, BufferUsage, CanvasSource, Geometry, GlProgram, Mesh, Shader, Texture } from 'pixi.js';
import { AFTERGLOW_MAX_SECONDS, AFTERGLOW_SECONDS } from './motionFx';
import {
  CLASSIC_FISH,
  FishMotion,
  FishSpine,
  STRAIGHT_FISH,
  fishParts,
  type FishForm,
  type FishPose,
  type Polygon,
} from './fishBody';

// Particle fish as one bending mesh: the straight fish is drawn once into a
// texture, and every frame each fish's strip of quads is bent along its own
// spine (beat and turn curl). All fish share one draw call; colour is per
// vertex, so each fish keeps its own tint.

const MARGIN = 4;
const TEXTURE_WIDTH = 512;
const TEXTURE_HEIGHT = 272;
// Bend resolution: segments behind the disc centre, shorter toward the
// tail where the curl bends most (the last is a third of the first). The
// part in front stays rigid, so it needs one column at the texture's front
// edge.
const SEGMENTS = 20;
const TAIL_DENSITY = 0.5;
const COLUMNS = SEGMENTS + 2;
const VERTICES = COLUMNS * 2;
const INDICES = (COLUMNS - 1) * 6;
// Each column reaches only as far as the fish does there, plus this margin
// (radii), not to the texture's edge. A tall column folds over itself on
// the inside of a tight bend and scrambles even a narrow tail; a short one
// only folds when the bend is tighter than the fish is wide.
const EXTENT_MARGIN = 0.15;
// Half-width (radii) over which the afterglow's life falls to 0 across the
// fish: a little wider than the body, so the body's glow keeps its width.
const AFTERGLOW_HALF_WIDTH_RADII = 1.3;
// Longest frame step for the beat, so a stalled tab does not jump.
const MAX_FRAME_SECONDS = 0.1;

// Where a form's straight fish lies in its picture.
type Layout = {
  // The picture's size in texels (512 x 272 at scale 1).
  width: number;
  height: number;
  // Texels per physics radius (53 for the app's fish at scale 1).
  texels: number;
  // The disc centre's column.
  headX: number;
  // The picture's edges in radii from the disc centre.
  front: number;
  back: number;
  side: number;
};

// `scale` enlarges the picture, for one large fish (the Ball's koi).
function pictureLayout(form: FishForm, scale = 1): Layout {
  const width = Math.round(TEXTURE_WIDTH * scale);
  const height = Math.round(TEXTURE_HEIGHT * scale);
  const margin = Math.round(MARGIN * scale);
  const texels = Math.floor((width - 2 * margin) / (form.nose + form.tail));
  const headX = margin + form.tail * texels;
  const layout = {
    width,
    height,
    texels,
    headX,
    front: (width - headX) / texels,
    back: headX / texels,
    side: height / 2 / texels,
  };
  if (layout.front < form.nose || layout.side < form.halfSpan) {
    throw new Error('Fish texture is too small for the fish');
  }
  return layout;
}

// Same maths as the particle shader: tint and alpha per vertex, with
// premultiplied alpha.
const VERTEX = `
attribute vec2 aPosition;
attribute vec2 aUV;
attribute vec4 aColor;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

varying vec2 vUV;
varying vec4 vColor;

void main(void) {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
  vColor = vec4(aColor.rgb * aColor.a, aColor.a);
}
`;

const FRAGMENT = `
varying vec2 vUV;
varying vec4 vColor;

uniform sampler2D uTexture;

void main(void) {
  gl_FragColor = texture2D(uTexture, vUV) * vColor;
}
`;

// A fish with a painted picture keeps the picture's own colours: the dot's
// colour gives only its opacity here, and still colours the afterglow.
const PAINTED_FRAGMENT = FRAGMENT.replace('* vColor;', '* vColor.a;');

// Afterglow stamp: the fish's colour as light, and the glow's life (aLife,
// a share of the longest life) as alpha, as afterglowTint does for
// sprites. Both fall from the fish's centre line to its sides, so the glow
// narrows as it dies; the fins, further out, leave little. A longer life
// is dimmer (afterglowBrightness).
const STAMP_VERTEX = `
attribute vec2 aPosition;
attribute vec2 aUV;
attribute vec4 aColor;
attribute float aLife;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

varying vec2 vUV;
varying vec3 vRgb;
varying float vLife;

void main(void) {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
  float seconds = max(aLife * ${AFTERGLOW_MAX_SECONDS.toFixed(4)}, ${AFTERGLOW_SECONDS.toFixed(4)});
  vRgb = aColor.rgb * sqrt(${AFTERGLOW_SECONDS.toFixed(4)} / seconds)
    * ${(AFTERGLOW_SECONDS / AFTERGLOW_MAX_SECONDS).toFixed(4)};
  vLife = aLife;
}
`;

const stampFragment = ({ height, texels }: Layout) => `
varying vec2 vUV;
varying vec3 vRgb;
varying float vLife;

uniform sampler2D uTexture;

void main(void) {
  float side = (vUV.y - 0.5) * ${(height / texels).toFixed(4)} / ${AFTERGLOW_HALF_WIDTH_RADII.toFixed(4)};
  float profile = texture2D(uTexture, vUV).a * clamp(1.0 - side * side, 0.0, 1.0);
  gl_FragColor = vec4(vRgb * profile, vLife * profile);
}
`;

// Afterglow footprint: the fish's shape at full opacity, whatever its tint,
// with the same antialiased edge as the fish, so no dark seam shows
// between the fish and its glow.
const FOOTPRINT_FRAGMENT = `
varying vec2 vUV;

uniform sampler2D uTexture;

void main(void) {
  gl_FragColor = vec4(texture2D(uTexture, vUV).a);
}
`;

// A painted coat (`koiPaint.ts`): the colour at a point of the straight fish,
// in radii. `paintCoat` makes its picture. The pictures of a school lie in a
// grid in the one texture, so it is still one draw call.
export type FishCoat = (x: number, y: number) => readonly [number, number, number];
const COAT_COLUMNS = 8;

export class FishMesh {
  readonly view: Mesh<Geometry, Shader>;
  private readonly source: CanvasSource;
  private readonly texture: Texture;
  private readonly layout: Layout;
  private readonly spine: FishSpine;
  // Half-height of each column, in radii; column 0 is the front edge.
  private readonly extents: Float64Array;
  private readonly motions: FishMotion[] = [];
  private positions = new Float32Array(0);
  private colors = new Uint32Array(0);
  private lives = new Float32Array(0);
  private positionBuffer: Buffer | null = null;
  private colorBuffer: Buffer | null = null;
  private lifeBuffer: Buffer | null = null;
  // The same buffers plus the afterglow life, for the afterglow stamp only;
  // the fish shader has no life attribute.
  private stampGeometry: Geometry | null = null;
  private count = 0;
  private rimWidthPercent = -1;
  private frameSeconds = 0;
  private lastFrameAt = -1;
  // Afterglow stamp and footprint, created on first use. Both share the
  // fish buffers: drawn before the fish are set, the stamp shows last
  // frame's bend; drawn after, the footprint shows this frame's.
  private afterglow: { stamp: Mesh<Geometry, Shader>; footprint: Mesh<Geometry, Shader> } | null = null;

  // Columns and rows of pictures in the texture; 1 and 1 without any.
  private grid: readonly [number, number] = [1, 1];
  private uvs = new Float32Array(0);
  private uvBuffer: Buffer | null = null;

  // With `pictures` (`paintCoat`, of the same form and scale), fish `i`
  // wears `pictures[i % pictures.length]`, and the rim width has no effect.
  constructor(
    private pictures: readonly HTMLCanvasElement[] = [],
    private readonly form: FishForm = CLASSIC_FISH,
    scale = 1,
  ) {
    this.layout = pictureLayout(form, scale);
    const { front, back, side } = this.layout;
    this.spine = new FishSpine(back, SEGMENTS, TAIL_DENSITY, form.tail);
    this.extents = columnExtents([front, ...[...this.spine.s].map((s) => -s)], form, side);
    this.grid = pictureGrid(pictures.length);
    const canvas = document.createElement('canvas');
    canvas.width = this.layout.width * this.grid[0];
    canvas.height = this.layout.height * this.grid[1];
    this.source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' });
    // Same as the round body texture: trilinear blending softened small dots.
    this.source.mipmapFilter = 'nearest';
    this.texture = new Texture({ source: this.source });
    const shader = new Shader({
      glProgram: pictures.length > 0
        ? GlProgram.from({ vertex: VERTEX, fragment: PAINTED_FRAGMENT, name: 'fish-mesh-painted' })
        : GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'fish-mesh' }),
      resources: { uTexture: this.source },
    });
    this.view = new Mesh({ geometry: this.buildGeometry(0), shader, texture: this.texture });
  }

  // Redrawn in place, so the shader's texture binding stays valid.
  draw(rimWidthPercent: number) {
    // Pictures have no rim: one drawing is enough.
    const wanted = this.pictures.length > 0 ? 100 : rimWidthPercent;
    if (this.rimWidthPercent === wanted) {
      return;
    }
    this.rimWidthPercent = wanted;
    const canvas = this.source.resource as HTMLCanvasElement;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('2D canvas is not available for the fish texture');
    }
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (this.pictures.length === 0) {
      drawFish(context, this.layout, fishParts(STRAIGHT_FISH, this.form), rimWidthPercent);
    }
    this.pictures.forEach((picture, index) => {
      const [column, row] = this.cell(index);
      context.drawImage(picture, column * this.layout.width, row * this.layout.height);
    });
    this.source.update();
  }

  // Dresses a painted school anew; the fish swim on, in the same texture.
  setPictures(pictures: readonly HTMLCanvasElement[]) {
    this.pictures = pictures;
    this.grid = pictureGrid(pictures.length);
    this.source.resize(this.layout.width * this.grid[0], this.layout.height * this.grid[1], 1);
    this.rimWidthPercent = -1;
    this.draw(100);
    for (let fish = 0; fish < this.count; fish += 1) {
      this.writeUvs(fish);
    }
    this.uvBuffer?.update();
  }

  private cell(fish: number): [number, number] {
    const index = this.pictures.length > 0 ? fish % this.pictures.length : 0;
    return [index % COAT_COLUMNS, Math.floor(index / COAT_COLUMNS)];
  }

  private writeUvs(fish: number) {
    const [column, row] = this.cell(fish);
    const [columns, rows] = this.grid;
    const { front, headX, texels, width, height } = this.layout;
    for (let col = 0; col < COLUMNS; col += 1) {
      // Column 0 is the front edge; then the spine from the disc centre
      // back to the texture's back edge.
      const textureX = col === 0 ? front : -this.spine.s[col - 1];
      const u = (column + (headX + textureX * texels) / width) / columns;
      const v = (this.extents[col] * texels) / height;
      // +y side is lower in the canvas.
      this.uvs.set([u, (row + 0.5 + v) / rows, u, (row + 0.5 - v) / rows], (fish * VERTICES + col * 2) * 2);
    }
  }

  // Called once per frame before the fish are set.
  setCount(count: number) {
    const now = performance.now();
    this.frameSeconds = this.lastFrameAt < 0
      ? 0
      : Math.min(Math.max(now - this.lastFrameAt, 0) / 1000, MAX_FRAME_SECONDS);
    this.lastFrameAt = now;

    if (this.motions.length > count) {
      this.motions.length = count;
    }
    if (count !== this.count) {
      const old = this.view.geometry;
      const oldStamp = this.stampGeometry;
      this.view.geometry = this.buildGeometry(count);
      if (this.afterglow && this.stampGeometry) {
        this.afterglow.stamp.geometry = this.stampGeometry;
        this.afterglow.footprint.geometry = this.view.geometry;
      }
      // Shares the old buffers (destroying a buffer twice is harmless) and
      // owns the life buffer.
      oldStamp?.destroy(true);
      old.destroy(true);
    }
  }

  // `heading` is the facing used for rotation and turn curl, or null when
  // the fish does not turn (it then faces +x and does not curl). `life` is
  // its afterglow life, a share of the longest life.
  setFish(
    index: number,
    x: number,
    y: number,
    radius: number,
    color: number,
    factor: number,
    heading: number | null,
    life = 0,
  ) {
    const motions = this.motions;
    while (motions.length <= index) {
      // Golden-ratio spacing spreads the beat phases, so a school does not
      // beat in step.
      motions.push(new FishMotion(((motions.length * 0.6180339887) % 1) * Math.PI * 2));
    }
    const pose = motions[index].update(factor, heading, this.frameSeconds);
    this.writeFish(index, x, y, radius, heading ?? 0, color, pose);
    this.lives.fill(life, index * VERTICES, (index + 1) * VERTICES);
  }

  // One fish in a pose already computed, facing `rotation`: the Ball's
  // fish keeps its own motion (`FishMotion`) and heading rules.
  setPosedFish(index: number, x: number, y: number, radius: number, rotation: number, color: number, pose: FishPose) {
    this.writeFish(index, x, y, radius, rotation, color, pose);
  }

  // Uploads this frame's vertices.
  finishFrame() {
    this.positionBuffer?.update();
    this.colorBuffer?.update();
    if (this.afterglow) {
      this.lifeBuffer?.update();
    }
  }

  get hasAfterglow() {
    return this.afterglow !== null;
  }

  // The stamp draws the fish's colour with its afterglow life; the
  // footprint draws the fish's shape at full opacity. Their blend modes
  // come from the afterglow buffer.
  afterglowViews() {
    if (!this.afterglow) {
      const mesh = (vertex: string, fragment: string, name: string, geometry: Geometry) => new Mesh({
        geometry,
        shader: new Shader({
          glProgram: GlProgram.from({ vertex, fragment, name }),
          resources: { uTexture: this.source },
        }),
        texture: this.texture,
      });
      this.afterglow = {
        stamp: mesh(STAMP_VERTEX, stampFragment(this.layout), 'fish-afterglow', this.stampGeometry ?? this.view.geometry),
        footprint: mesh(VERTEX, FOOTPRINT_FRAGMENT, 'fish-footprint', this.view.geometry),
      };
    }
    return this.afterglow;
  }

  destroy() {
    this.afterglow?.stamp.destroy();
    this.afterglow?.footprint.destroy();
    this.stampGeometry?.destroy(true);
    this.view.destroy();
    this.texture.destroy(false);
    this.source.destroy();
  }

  private writeFish(
    index: number,
    x: number,
    y: number,
    radius: number,
    rotation: number,
    color: number,
    pose: FishPose,
  ) {
    const spine = this.spine.compute(pose);
    const cos = Math.cos(rotation) * radius;
    const sin = Math.sin(rotation) * radius;
    const positions = this.positions;
    let offset = index * VERTICES * 2;
    // Writes one column: a spine point and the two ends of its extent.
    let col = 0;
    const column = (px: number, py: number, nx: number, ny: number) => {
      const extent = this.extents[col];
      col += 1;
      const ux = px + nx * extent;
      const uy = py + ny * extent;
      const lx = px - nx * extent;
      const ly = py - ny * extent;
      positions[offset] = x + ux * cos - uy * sin;
      positions[offset + 1] = y + ux * sin + uy * cos;
      positions[offset + 2] = x + lx * cos - ly * sin;
      positions[offset + 3] = y + lx * sin + ly * cos;
      offset += 4;
    };
    column(this.layout.front, 0, 0, 1);
    for (let point = 0; point <= SEGMENTS; point += 1) {
      const angle = spine.angle[point];
      column(spine.x[point], spine.y[point], -Math.sin(angle), Math.cos(angle));
    }
    this.colors.fill(color, index * VERTICES, (index + 1) * VERTICES);
  }

  private buildGeometry(count: number) {
    this.count = count;
    this.positions = new Float32Array(Math.max(count, 1) * VERTICES * 2);
    this.colors = new Uint32Array(Math.max(count, 1) * VERTICES);
    this.lives = new Float32Array(Math.max(count, 1) * VERTICES);
    this.uvs = new Float32Array(this.positions.length);
    const indices = new Uint32Array(Math.max(count, 1) * INDICES);
    for (let fish = 0; fish < count; fish += 1) {
      const vertexBase = fish * VERTICES;
      this.writeUvs(fish);
      for (let col = 0; col < COLUMNS; col += 1) {
        if (col > 0) {
          const a = vertexBase + (col - 1) * 2;
          const i = (fish * (COLUMNS - 1) + col - 1) * 6;
          indices.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i);
        }
      }
    }
    const usage = BufferUsage.VERTEX | BufferUsage.COPY_DST;
    this.positionBuffer = new Buffer({ data: this.positions, usage, label: 'fish-positions' });
    this.colorBuffer = new Buffer({ data: this.colors, usage, label: 'fish-colors' });
    this.lifeBuffer = new Buffer({ data: this.lives, usage, label: 'fish-afterglow-lives' });
    this.uvBuffer = new Buffer({ data: this.uvs, usage, label: 'fish-uvs' });
    const attributes = {
      aPosition: { buffer: this.positionBuffer, format: 'float32x2' as const },
      aUV: { buffer: this.uvBuffer, format: 'float32x2' as const },
      aColor: { buffer: this.colorBuffer, format: 'unorm8x4' as const },
    };
    const indexBuffer = new Buffer({
      data: count > 0 ? indices : new Uint32Array(0),
      usage: BufferUsage.INDEX | BufferUsage.COPY_DST,
      label: 'fish-indices',
    });
    this.stampGeometry = new Geometry({
      attributes: { ...attributes, aLife: { buffer: this.lifeBuffer, format: 'float32' } },
      indexBuffer,
    });
    return new Geometry({ attributes, indexBuffer });
  }
}

function pictureGrid(pictures: number): [number, number] {
  const count = Math.max(pictures, 1);
  return [Math.min(count, COAT_COLUMNS), Math.ceil(count / COAT_COLUMNS)];
}

// Half-height per column (x in radii, front to back): the straight fish's
// reach between the neighbouring columns, plus the margin.
function columnExtents(xs: number[], form: FishForm, side: number) {
  const points = fishParts(STRAIGHT_FISH, form).flat();
  const extents = new Float64Array(xs.length);
  for (let col = 0; col < xs.length; col += 1) {
    const front = xs[Math.max(col - 1, 0)];
    const back = xs[Math.min(col + 1, xs.length - 1)];
    let reach = 0;
    for (const [x, y] of points) {
      if (x <= front && x >= back) {
        reach = Math.max(reach, Math.abs(y));
      }
    }
    extents[col] = Math.min(reach + EXTENT_MARGIN, side);
  }
  return extents;
}

// One coat's picture: its colours inside the fish's outline. Only the
// texels of the fish are painted, about a quarter of the picture.
export function paintCoat(coat: FishCoat, form: FishForm = CLASSIC_FISH, scale = 1) {
  const layout = pictureLayout(form, scale);
  const { headX, texels, width, height } = layout;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    throw new Error('2D canvas is not available for a fish coat');
  }
  drawFish(context, layout, fishParts(STRAIGHT_FISH, form), 100);
  const image = context.getImageData(0, 0, width, height);
  const { data } = image;
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const at = (row * width + column) * 4;
      if (data[at + 3] === 0) {
        continue;
      }
      const colour = coat((column + 0.5 - headX) / texels, (row + 0.5 - height / 2) / texels);
      data[at] = colour[0];
      data[at + 1] = colour[1];
      data[at + 2] = colour[2];
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

// Each part (body, two fins) is filled, or, for Rim width < 100%, gets an
// inside-only rim: clipped to the part and stroked twice as wide, so thin
// parts close up into solid fill. Fin rims are drawn over the body rim.
function drawFish(
  context: CanvasRenderingContext2D,
  { headX, texels, height }: Layout,
  parts: Polygon[],
  rimWidthPercent: number,
) {
  context.fillStyle = '#ffffff';
  context.strokeStyle = '#ffffff';
  context.lineJoin = 'round';
  for (const part of parts) {
    const path = new Path2D();
    for (const [x, y] of part) {
      path.lineTo(headX + x * texels, height / 2 + y * texels);
    }
    path.closePath();
    if (rimWidthPercent >= 100) {
      context.fill(path);
      continue;
    }
    context.save();
    context.clip(path);
    context.lineWidth = 2 * texels * (rimWidthPercent / 100);
    context.stroke(path);
    context.restore();
  }
}
