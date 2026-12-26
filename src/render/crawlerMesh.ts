// The dots' crawlers drawn on the GPU, every skin (default
// `?crawldraw=gl`; specs `Proposed: the crawlers drawn on the GPU, a
// trial`, `Proposed: `Caterpillar`, `Snake` and `Parasite` drawn on the
// GPU` and `Proposed: 500 crawlers`, step 3). The straight body is painted
// once per build, skin and pattern by `drawLarva` itself, with the squirm
// at rest and the skin's reference tone, and below it the same body
// blurred once in black for the shadow. Each frame every body becomes a
// strip of quads laid on its own samples (`larvaLayout`), and the picture
// follows, bent along the body: the technique of `fishMesh.ts`
// (`docs/tech/spine-bent-mesh.md`). All bodies are one mesh and one draw
// call; each body's shade is its vertices' tint over the reference tone.
// Marks in a fixed colour (the caterpillar's yellow, the parasite's white,
// the snake's sheen and eyes) lie in a third band of the picture, read at
// the same place and laid over the tinted body untinted.
// Skin `Plain` is a white capsule painted by `drawPlainCrawler`; each
// body's colour, and its `Squirm` shade per sample, are the vertex colours.
// Below `Rim %` 100 each body is a ring whose inside is cut out, as on the
// canvas (spec `Proposed: the rings cut out on the GPU`), in a layer of its
// own with a depth buffer: a first draw writes only depth where a body
// covers, the body on top nearest; the filled bodies are drawn where each
// is the nearest; then a third strip per body, the capsule narrowed by the
// ring's width, erases the inside where its body is the nearest
// (`docs/tech/depth-buffer-cut-out.md`).
// The picture's resolution follows the largest body on screen.

import { vectorLength } from '../sim/vectorLength';
import { AlphaFilter, Buffer, BufferUsage, CanvasSource, Container, Geometry, GlProgram, Mesh, RenderContainer, Shader, Texture, UniformGroup, type Renderer } from 'pixi.js';
import type { CrawlersSnapshot } from '../sim/crawlers';
import { BODY_FOLD_MARGIN, foldReach, smoothNormals } from './crawlerStrip';
import {
  crossesItself,
  drawLarva,
  drawPlainCrawler,
  LARVA_BODY,
  larvaLayout,
  larvaOutline,
  larvaReferenceTone,
  PARASITE_ALPHA,
  plainLayout,
  plainRimWidth,
  plainShaded,
  SELF_PIECES,
  TOP_GROW,
  TOP_SHADOW_ALPHA,
  TOP_SHADOW_BLUR,
  TOP_SHADOW_OFFSET,
  type LarvaForm,
  type LarvaLayout,
  type LarvaSkin,
  type SnakePattern,
} from './larvaPaint';

// Named knobs.
// Beyond the body's half-width, how far (radii) each column of the body
// strip reaches: the outline stroke and the edge's soft pixels.
const BODY_PAD = 0.15;
// The same for the shadow strip: the blur reaches about 1.5 times the
// canvas's `shadowBlur` value beyond the body.
const SHADOW_PAD = 1.5 * TOP_SHADOW_BLUR;
// The picture's widest side, in texels.
const MAX_TEXTURE = 4096;
// Texels per radius are kept in steps of a quarter octave, so a slowly
// changing scale does not repaint the picture every frame.
const DENSITY_STEPS_PER_OCTAVE = 4;
// Shadow strips of bodies whose lift is below this are folded to a point,
// so the GPU does not fill them.
const LIFT_SHOWN = 0.004;
// A body lying over itself is cut in the canvas's pieces (`SELF_PIECES`),
// the nose's nearest; their depths step over this share of the gap to the
// next body up, so they never reach it. Any other body has one depth: a
// depth that ran along the body would let the strip's folds on the inside
// of a tight bend cut the ring's inner edge into speckles.
const DEPTH_ALONG = 0.9;
// Strips per body: 0 the shadow, 1 the body, 2 the ring's inside (`Plain`
// below `Rim %` 100; folded to a point otherwise).
const STRIPS = 3;
// The coloured and erasing draws test their depth this share of the gap
// between two bodies nearer than the depth draw wrote it: where a body's
// pieces meet, depth runs across a quad, and the body's and the inside's
// quads (laid differently) give one pixel slightly different depths.
const DEPTH_SLACK = 0.1;
// A ring's inside is held back on the inside of a bend further than the
// shadow (`FOLD_MARGIN`): near the crossing its columns meet in slivers
// that speckle the ring.
const INSIDE_FOLD_MARGIN = 0.5;
// Anisotropic filtering for the rings: a body pressed lengthwise squeezes
// the picture along it, and plain mipmapping then blurs it across too, so
// a thin ring fades.
const RING_ANISOTROPY = 8;

// The skins the mesh draws: the species skins and `Plain`.
export type MeshSkin = LarvaSkin | 'plain';

// Skin `Plain`: per body index of the snapshot its colour (0xrrggbb, `Glow`
// applied), and `Rim %`.
export type MeshPlain = { colours: Uint32Array; rim: number };

const WHITE: readonly [number, number, number] = [255, 255, 255];

const VERTEX = `
attribute vec2 aPosition;
attribute vec2 aUV;
attribute vec4 aColor;
// Clip-space depth: the body on top nearest (smaller); used for the rings.
attribute float aDepth;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
// Subtracted from the depth (\`DEPTH_SLACK\`): 0 in the depth draw.
uniform float uSlack;

varying vec2 vUV;
varying vec4 vColor;
varying float vBody;

void main(void) {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, aDepth - uSlack, 1.0);
  vUV = aUV;
  vColor = vec4(aColor.rgb * aColor.a, aColor.a);
  // Body strips are opaque; shadow strips carry their strength in alpha.
  vBody = step(0.999, aColor.a);
}
`;

const FRAGMENT = `
varying vec2 vUV;
varying vec4 vColor;
varying float vBody;

uniform sampler2D uTexture;
// How far below the body band the fixed-colour marks band lies, in v.
uniform float uMarks;
// 0 the coloured draw; 1 the rings' depth draw (depth where the body covers
// the pixel at least half, no colour); 2 the rings' erasing draw (the
// picture's alpha, blended \`erase\`).
uniform float uMode;
// The mesh's own tint and alpha (Pixi's local uniform, premultiplied):
// carries \`view.alpha\`, the crawlers' \`Opacity\`.
uniform vec4 uColor;

void main(void) {
  vec4 picture = texture2D(uTexture, vUV);
  if (uMode > 1.5) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, picture.a);
    return;
  }
  if (uMode > 0.5) {
    if (picture.a * vBody < 0.5) discard;
    gl_FragColor = vec4(0.0);
    return;
  }
  vec4 body = picture * vColor;
  vec4 marks = texture2D(uTexture, vUV + vec2(0.0, uMarks)) * vBody;
  gl_FragColor = (marks + body * (1.0 - marks.a)) * uColor;
}
`;

// Where the straight larva lies in the picture. Lengths in world units of
// the painting, `scale` texels per world unit.
type Picture = {
  key: string;
  form: LarvaForm;
  skin: MeshSkin;
  // The tone the picture is painted at (`larvaReferenceTone`).
  reference: readonly [number, number, number];
  // The radius the picture is painted at, and texels per world unit.
  radius: number;
  scale: number;
  width: number;
  height: number;
  // Per sample: x of its spine point and its half-width at rest (world).
  xs: Float64Array;
  rest: Float64Array;
  // Sample count (`n`); columns per strip are `n + 3`.
  n: number;
  // The y of the body band's middle; the shadow band's lies `band` lower,
  // the fixed-colour marks band's `2 * band` lower.
  middle: number;
  band: number;
};

// Before the rings' depth draw: a depth buffer on the rings' layer (Pixi
// makes a filter's layer without one), cleared, and the comparison
// `LEQUAL`, so the later draws pass where their own body wrote. Pixi sets
// depth test and depth writes per draw but never the comparison (WebGL
// starts at `LESS`).
function prepareDepth(renderer: Renderer) {
  if (!('gl' in renderer)) return;
  renderer.renderTarget.ensureDepthStencil();
  const gl = renderer.gl as WebGLRenderingContext;
  gl.depthMask(true);
  gl.clearDepth(1);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.depthFunc(gl.LEQUAL);
}

function crawlerUniforms(mode: number) {
  return new UniformGroup({
    uMarks: { value: 0, type: 'f32' },
    uMode: { value: mode, type: 'f32' },
    uSlack: { value: 0, type: 'f32' },
  });
}

export class CrawlerMesh {
  // The coloured draw (`body`) for every skin; for the rings before it a
  // fresh depth buffer (`prepare`) and the depth draw (`hull`), after it the
  // erasing draw of the insides (`hollow`).
  readonly view = new Container();
  private readonly prepare = new RenderContainer({ render: (renderer) => prepareDepth(renderer) });
  private readonly hull: Mesh<Geometry, Shader>;
  private readonly body: Mesh<Geometry, Shader>;
  private readonly hollow: Mesh<Geometry, Shader>;
  private readonly source: CanvasSource;
  private readonly texture: Texture;
  private readonly uniforms = crawlerUniforms(0);
  private readonly hullUniforms = crawlerUniforms(1);
  private readonly hollowUniforms = crawlerUniforms(2);
  // The insides' index buffer (the strips 2), over the shared vertices.
  private hollowIndices: Buffer | null = null;
  private picture: Picture | null = null;
  private count = 0;
  private columns = 0;
  private positions = new Float32Array(0);
  private uvs = new Float32Array(0);
  private colors = new Uint32Array(0);
  private positionBuffer: Buffer | null = null;
  private colorBuffer: Buffer | null = null;
  private depths = new Float32Array(0);
  private depthBuffer: Buffer | null = null;
  // Per slot the pieces its depths were written for, and whether any
  // changed this frame: depth is sent to the GPU only then.
  private piecesOf = new Int8Array(0);
  private depthsChanged = false;
  private uvBuffer: Buffer | null = null;
  // `Opacity` below 100%: the bodies are drawn opaque and the whole layer
  // made translucent once, as the canvas does, so overlapping bodies and a
  // strip lying over itself in a tight bend do not show through. The rings
  // always take the layer (at `Opacity` 100% too): erasing needs a
  // transparent ground of their own.
  private readonly fade = new AlphaFilter({ alpha: 1, resolution: 'inherit' });
  private readonly fadeList = [this.fade];
  // Picture repaints since the page opened (for the overlay and tests).
  repaints = 0;
  private normals: number[] = [];
  private reach: number[] = [];
  private bodyReach: number[] = [];
  private insideReach: number[] = [];
  // Per strip: the picture band's middle `v`, and per column the picture
  // half-extent in `v`.
  private uvMiddle: [number, number, number] = [0, 0, 0];
  private uvExtent: [number[], number[], number[]] = [[], [], []];

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    this.source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' });
    this.source.mipmapFilter = 'linear';
    this.texture = new Texture({ source: this.source });
    // One program for all draws, so each computes the same depth for a
    // pixel and the later draws' `LEQUAL` passes where their body wrote.
    const glProgram = GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'crawler-mesh' });
    const shaderOf = (uniforms: UniformGroup) => new Shader({ glProgram, resources: { uTexture: this.source, crawlerUniforms: uniforms } });
    const { main, inside } = this.buildGeometry(0, 0);
    this.hull = new Mesh({ geometry: main, shader: shaderOf(this.hullUniforms), texture: this.texture });
    this.body = new Mesh({ geometry: main, shader: shaderOf(this.uniforms), texture: this.texture });
    this.hollow = new Mesh({ geometry: inside, shader: shaderOf(this.hollowUniforms), texture: this.texture });
    this.hollow.blendMode = 'erase';
    // Only the depth draw writes depth: the coloured strip reaches past the
    // body's edge (`BODY_PAD`), and would claim a margin round each body in
    // which a lower ring's inside then stays filled.
    this.body.state.depthMask = false;
    this.hollow.state.depthMask = false;
    this.prepare.visible = false;
    this.hull.visible = false;
    this.hollow.visible = false;
    this.view.addChild(this.prepare, this.hull, this.body, this.hollow);
  }

  // One frame. `lifts` and `tones` are per body index of the snapshot
  // (`tones` unused for `Plain`, which takes `plain`); `pixelScale` is
  // device pixels per world unit.
  draw(
    snapshot: CrawlersSnapshot,
    form: LarvaForm,
    skin: MeshSkin,
    pattern: SnakePattern,
    waves: boolean,
    pixelScale: number,
    lifts: Float64Array,
    tones: readonly (readonly [number, number, number])[],
    opacity: number,
    plain: MeshPlain | null = null,
  ) {
    let largest = 0;
    for (let i = 0; i < snapshot.count; i += 1) largest = Math.max(largest, snapshot.radius[i]);
    const rim = skin === 'plain' && plain ? Math.min(Math.max(plain.rim, 0), 100) : 100;
    const picture = this.paint(form, skin, pattern, largest, pixelScale);
    const columns = picture.n + 3;
    const count = snapshot.order.length;
    if (count !== this.count || columns !== this.columns) {
      const old = this.body.geometry;
      const oldInside = this.hollow.geometry;
      const oldIndices = this.hollowIndices;
      const { main, inside } = this.buildGeometry(count, columns);
      this.body.geometry = main;
      this.hull.geometry = main;
      this.hollow.geometry = inside;
      oldInside.destroy(false);
      oldIndices?.destroy();
      old.destroy(true);
    }
    for (let slot = 0; slot < count; slot += 1) {
      const i = snapshot.order[slot];
      this.writeBody(slot, snapshot, i, form, skin, waves, lifts[i], tones[i], plain ? plain.colours[i] : 0, rim);
    }
    this.positionBuffer?.update();
    this.colorBuffer?.update();
    this.uvBuffer?.update();
    const cutOut = skin === 'plain' && rim < 100;
    if (cutOut) {
      if (this.depthsChanged) this.depthBuffer?.update();
      this.depthsChanged = false;
      const slack = (2 * DEPTH_SLACK) / (Math.max(count, 1) + 1);
      this.uniforms.uniforms.uSlack = slack;
      this.hollowUniforms.uniforms.uSlack = slack;
    } else {
      this.uniforms.uniforms.uSlack = 0;
    }
    const anisotropy = cutOut ? RING_ANISOTROPY : 1;
    if (this.source.maxAnisotropy !== anisotropy) this.source.maxAnisotropy = anisotropy;
    this.prepare.visible = cutOut;
    this.hull.visible = cutOut;
    this.hollow.visible = cutOut;
    this.hull.state.depthTest = cutOut;
    this.body.state.depthTest = cutOut;
    this.hollow.state.depthTest = cutOut;
    if (opacity < 1 || cutOut) {
      this.fade.alpha = opacity;
      if (this.view.filters !== this.fadeList) this.view.filters = this.fadeList;
    } else if (this.view.filters) {
      this.view.filters = null;
    }
    this.view.visible = true;
  }

  destroy() {
    this.view.filters = null;
    this.fade.destroy();
    this.view.destroy({ children: true });
    this.texture.destroy(false);
    this.source.destroy();
  }

  // The picture for this build, skin and pattern at about the largest
  // body's size on screen; repainted only when one of them or the quantised
  // size changes. `Plain` is always the filled capsule (a ring's inside is
  // erased by its own strip).
  private paint(form: LarvaForm, skin: MeshSkin, pattern: SnakePattern, largest: number, pixelScale: number): Picture {
    const radius = Math.max(Math.ceil(largest * 2) / 2, 0.5);
    const texelsPerRadius = Math.max(radius * pixelScale, 4);
    const step = 2 ** (Math.ceil(Math.log2(texelsPerRadius) * DENSITY_STEPS_PER_OCTAVE) / DENSITY_STEPS_PER_OCTAVE);
    const pictured: SnakePattern = skin === 'snake' ? pattern : 'plain';
    const key = `${form}:${skin}:${pictured}:${radius}:${step}`;
    if (this.picture?.key === key) return this.picture;

    // The straight body: joints along +x from the head, so the nose lies
    // at the left and the samples' normals point up (-y).
    const body = LARVA_BODY[form];
    const joints = new Float64Array(body.joints * 2);
    for (let j = 0; j < body.joints; j += 1) joints[j * 2] = j * body.spacing * radius;
    const layout: LarvaLayout = skin === 'plain'
      ? plainLayout(joints, 0, radius, form, 0, 'off')
      : larvaLayout(joints, 0, radius, form, skin, 0, false);
    const { n, centre, widths } = layout;
    let widest = 0;
    for (const w of widths) widest = Math.max(widest, w);
    const padX = widest + (SHADOW_PAD + 0.1) * radius;
    const half = widest + (SHADOW_PAD + 0.1) * radius;
    const lengthWorld = centre[n * 2] - centre[0] + 2 * padX;
    const scale = Math.min(step / radius, MAX_TEXTURE / lengthWorld, MAX_TEXTURE / (6 * half));
    const width = Math.ceil(lengthWorld * scale);
    const height = Math.ceil(6 * half * scale);
    const shiftX = padX - centre[0];
    const xs = new Float64Array(n + 1);
    const rest = new Float64Array(n + 1);
    for (let k = 0; k <= n; k += 1) {
      xs[k] = centre[k * 2] + shiftX;
      rest[k] = widths[k];
    }

    const reference = skin === 'plain' ? WHITE : larvaReferenceTone(skin, pictured);
    this.source.resize(width, height, 1);
    const canvas = this.source.resource as HTMLCanvasElement;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas is not available for the crawler picture');
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    // The body band.
    context.setTransform(scale, 0, 0, scale, shiftX * scale, half * scale);
    if (skin === 'plain') {
      drawPlainCrawler(context, joints, 0, radius, {
        squirm: 0,
        lift: 0,
        shadow: false,
        grow: false,
        pixelRatio: scale,
        colour: 0xffffff,
        form,
        outline: 'capsule',
        squirmLook: 'off',
        edge: false,
        rim: 100,
      });
    } else {
      const look = {
        squirm: 0,
        lift: 0,
        shadow: false,
        grow: false,
        pixelRatio: scale,
        tone: reference,
        form,
        waves: false,
        skin,
        pattern: pictured,
      };
      drawLarva(context, joints, 0, radius, { ...look, layer: 'body' });
      // The fixed-colour marks band (empty for the larva).
      if (skin !== 'larva') {
        context.setTransform(scale, 0, 0, scale, shiftX * scale, 5 * half * scale);
        drawLarva(context, joints, 0, radius, { ...look, layer: 'marks' });
      }
    }
    // The shadow band: the outline filled far to the left, its shadow
    // thrown back into place (canvas `filter` is missing on iPad Safari).
    const far = lengthWorld + 10 * radius;
    context.setTransform(scale, 0, 0, scale, (shiftX - far) * scale, 3 * half * scale);
    context.shadowColor = 'rgba(0, 0, 0, 1)';
    context.shadowBlur = TOP_SHADOW_BLUR * radius * scale;
    context.shadowOffsetX = far * scale;
    context.shadowOffsetY = 0;
    // The translucent parasite throws a fainter shadow, as on the canvas
    // (a shadow takes the alpha of what is filled).
    context.fillStyle = skin === 'parasite' ? `rgba(0, 0, 0, ${PARASITE_ALPHA})` : '#000';
    context.fill(larvaOutline(layout));
    context.shadowColor = 'transparent';
    context.setTransform(1, 0, 0, 1, 0, 0);
    this.source.update();
    this.uniforms.uniforms.uMarks = (4 * half * scale) / height;
    this.repaints += 1;

    this.picture = { key, form, skin, reference, radius, scale, width, height, xs, rest, n, middle: half, band: 2 * half };
    // New texture coordinates for the bodies already laid out.
    this.columns = -1;
    return this.picture;
  }

  private writeBody(
    slot: number,
    snapshot: CrawlersSnapshot,
    i: number,
    form: LarvaForm,
    skin: MeshSkin,
    waves: boolean,
    lift: number,
    tone: readonly [number, number, number],
    colour: number,
    rim: number,
  ) {
    const picture = this.picture!;
    const radius = snapshot.radius[i];
    const plain = skin === 'plain'
      ? plainLayout(snapshot.joints, i, radius, form, snapshot.squirm[i], waves ? 'shade' : 'off')
      : null;
    const { n, centre, widths } = plain ?? larvaLayout(snapshot.joints, i, radius, form, skin as LarvaSkin, snapshot.squirm[i], waves);
    const perJoint = n / Math.max(LARVA_BODY[form].joints - 1, 1);
    const normals = smoothNormals(centre, n, Math.max(2, Math.round(perJoint / 2)), this.normals);
    const reach = foldReach(centre, normals, n, this.reach);
    const translucent = skin === 'parasite';
    const ring = plain !== null && rim < 100;
    const bodyReach = translucent ? foldReach(centre, normals, n, this.bodyReach, BODY_FOLD_MARGIN) : reach;
    const columns = n + 3;
    if (ring) this.writeDepth(slot, columns, n, crossesItself({ centre, widths }) ? SELF_PIECES : 1);
    // A ring's inside: the capsule narrowed by the ring's width (the canvas
    // strokes the outline clipped to its inside, so half its stroke shows).
    const ringWidth = ring ? plainRimWidth(form, radius, rim) / 2 : 0;
    const insideReach = ring ? foldReach(centre, normals, n, this.insideReach, INSIDE_FOLD_MARGIN) : reach;
    const grow = 1 + TOP_GROW * lift;
    const mid = n >> 1;
    const mx = centre[mid * 2];
    const my = centre[mid * 2 + 1];
    // The tangents toward the nose at sample 0 and toward the tail at `n`.
    let hx = centre[0] - centre[2];
    let hy = centre[1] - centre[3];
    const hl = vectorLength(hx, hy) || 1;
    hx /= hl;
    hy /= hl;
    let tx = centre[n * 2] - centre[(n - 1) * 2];
    let ty = centre[n * 2 + 1] - centre[(n - 1) * 2 + 1];
    const tl = vectorLength(tx, ty) || 1;
    tx /= tl;
    ty /= tl;
    const positions = this.positions;
    // A `Plain` ring casts no shadow: on the canvas its shadow falls inside
    // the outline and is cut out with the inside.
    const shadowShown = lift >= LIFT_SHOWN && !ring;
    const ox = TOP_SHADOW_OFFSET * 0.6 * radius;
    const oy = TOP_SHADOW_OFFSET * radius;
    for (let strip = 0; strip < STRIPS; strip += 1) {
      const pad = (strip === 0 ? SHADOW_PAD : BODY_PAD) * radius;
      const dx = strip === 0 ? ox : 0;
      const dy = strip === 0 ? oy : 0;
      let at = ((slot * STRIPS + strip) * columns) * 4;
      if ((strip === 0 && !shadowShown) || (strip === 2 && !ring)) {
        positions.fill(centre[0], at, at + columns * 4);
        at += columns * 4;
        continue;
      }
      for (let c = 0; c < columns; c += 1) {
        const k = c === 0 ? 0 : c === columns - 1 ? n : c - 1;
        // The column's picture half-width at rest, at this body's size.
        const rest = (picture.rest[k] / picture.radius) * radius;
        // A ring's strips are scaled with the picture's margin, so the
        // capsule's edge lies exactly at the body's half-width (strip 1) and
        // the ring's width inside it (strip 2, the inside), however much
        // the body swells or narrows: a ring a pixel or two wide is lost if
        // its edges drift. Otherwise the margin is added to the half-width.
        const target = strip === 2 ? Math.max(widths[k] - ringWidth, 0) : widths[k];
        const exact = ring && strip > 0 && rest > 0;
        const fit = exact ? target / rest : 1;
        let px: number;
        let py: number;
        if (c === 0 || c === columns - 1) {
          const reach = exact ? (rest + pad) * fit : rest + pad;
          px = centre[k * 2] + (c === 0 ? hx : tx) * reach;
          py = centre[k * 2 + 1] + (c === 0 ? hy : ty) * reach;
        } else {
          px = centre[k * 2];
          py = centre[k * 2 + 1];
        }
        const extent = (exact ? (rest + pad) * fit : widths[k] + pad) || 1e-6;
        // On the inside of a bend tighter than the strip is wide, the
        // shadow's column reaches only as far as it can without crossing
        // its neighbours, the picture cut at the same share: its crossing
        // triangles would darken thin streaks. The opaque body is left to
        // lie over itself there, as the canvas outline does; the translucent
        // parasite's body is held back as the shadow is (its crossing
        // triangles would show as thin bright streaks). A ring's inside is
        // held back as the shadow is: the ring then stays whole on the inside
        // of the bend, as the canvas's stroke does where the outline crosses
        // itself.
        const held = strip === 0 ? reach : strip === 2 ? insideReach : translucent ? bodyReach : null;
        const plus = held ? Math.min(extent, held[k * 2]) : extent;
        const minus = held ? Math.min(extent, held[k * 2 + 1]) : extent;
        const nx = normals[k * 2];
        const ny = normals[k * 2 + 1];
        const gx = mx + (px - mx) * grow + dx;
        const gy = my + (py - my) * grow + dy;
        positions[at] = gx + nx * plus * grow;
        positions[at + 1] = gy + ny * plus * grow;
        positions[at + 2] = gx - nx * minus * grow;
        positions[at + 3] = gy - ny * minus * grow;
        // Held back, the shadow's and parasite's picture is cut; a ring's
        // inside is squeezed instead, so its soft edge stays and it only
        // narrows (a cut edge would be hard, and star-shaped where the
        // columns meet).
        const v = this.uvMiddle[strip];
        const pictureExtent = this.uvExtent[strip][c];
        const squeezed = strip === 2;
        this.uvs[at + 1] = v - pictureExtent * (squeezed ? 1 : plus / extent);
        this.uvs[at + 3] = v + pictureExtent * (squeezed ? 1 : minus / extent);
        at += 4;
      }
    }
    const colours = this.colors;
    const base = slot * STRIPS * columns * 2;
    // The inside's strip draws only the picture's alpha; opaque marks it as
    // a body strip.
    colours.fill(0xff000000, base + columns * 4, base + columns * 6);
    const shadow = shadowShown ? (Math.round(TOP_SHADOW_ALPHA * lift * 255) << 24) >>> 0 : 0;
    colours.fill(shadow, base, base + columns * 2);
    if (plain) {
      // Each column the body's colour, lighter where it bunches and darker
      // where it stretches (`shade`, filled bodies only, as on the canvas).
      const shade = waves && rim >= 100;
      let at = base + columns * 2;
      for (let c = 0; c < columns; c += 1) {
        const k = c === 0 ? 0 : c === columns - 1 ? n : c - 1;
        const rgb = shade ? plainShaded(colour, plain.bunch[k]) : colour;
        const abgr = (((rgb & 255) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 255) | (255 << 24)) >>> 0;
        colours[at] = abgr;
        colours[at + 1] = abgr;
        at += 2;
      }
      return;
    }
    const [r0, g0, b0] = picture.reference;
    const tint = (Math.min(255, Math.round((tone[0] / r0) * 255))
      | (Math.min(255, Math.round((tone[1] / g0) * 255)) << 8)
      | (Math.min(255, Math.round((tone[2] / b0) * 255)) << 16)
      | (255 << 24)) >>> 0;
    colours.fill(tint, base + columns * 2, base + columns * 4);
  }

  // The depth of the body and inside strips in `slot`: one value, or
  // `pieces` steps from the tail (farthest) to the nose, each piece as the
  // canvas cuts it.
  private writeDepth(slot: number, columns: number, n: number, pieces: number) {
    if (this.piecesOf[slot] === pieces) return;
    this.piecesOf[slot] = pieces;
    this.depthsChanged = true;
    const span = Math.max(this.count, 1) + 1;
    const first = (slot * STRIPS + 1) * columns * 2;
    for (let c = 0; c < columns; c += 1) {
      const k = c === 0 ? 0 : c === columns - 1 ? n : c - 1;
      const piece = pieces > 1 ? Math.min(Math.floor((k * pieces) / n), pieces - 1) : 0;
      const level = slot + (pieces > 1 ? (DEPTH_ALONG * (pieces - 1 - piece)) / (pieces - 1) : 0);
      const z = 1 - (2 * (level + 0.5)) / span;
      for (const at of [first + c * 2, first + columns * 2 + c * 2]) {
        this.depths[at] = z;
        this.depths[at + 1] = z;
      }
    }
  }

  // Texture coordinates for one strip's columns (the same for every body).
  private writeUvs(slot: number, strip: number, columns: number) {
    const picture = this.picture;
    if (!picture) return;
    const { n, xs, rest, scale, width, height, radius } = picture;
    const pad = (strip === 0 ? SHADOW_PAD : BODY_PAD) * radius;
    const middle = strip === 0 ? picture.middle + picture.band : picture.middle;
    let at = ((slot * STRIPS + strip) * columns) * 4;
    for (let c = 0; c < columns; c += 1) {
      const k = c === 0 ? 0 : c === columns - 1 ? n : c - 1;
      const x = c === 0 ? xs[0] - (rest[0] + pad) : c === columns - 1 ? xs[n] + (rest[n] + pad) : xs[k];
      const extent = rest[k] + pad;
      const u = (x * scale) / width;
      this.uvMiddle[strip] = (middle * scale) / height;
      this.uvExtent[strip][c] = (extent * scale) / height;
      // The + normal side points up (-y) in the picture.
      this.uvs[at] = u;
      this.uvs[at + 1] = ((middle - extent) * scale) / height;
      this.uvs[at + 2] = u;
      this.uvs[at + 3] = ((middle + extent) * scale) / height;
      at += 4;
    }
  }

  // The shadow and body strips (`main`: the depth and coloured draws) and
  // the insides (`inside`: the erasing draw), over one set of vertices.
  private buildGeometry(count: number, columns: number) {
    this.count = count;
    this.columns = columns;
    const strips = Math.max(count, 1) * STRIPS;
    const vertices = strips * Math.max(columns, 1) * 2;
    this.positions = new Float32Array(vertices * 2);
    this.uvs = new Float32Array(vertices * 2);
    this.colors = new Uint32Array(vertices);
    // The body in slot `s` lies at level `s` (higher is nearer; its pieces
    // up to `s + DEPTH_ALONG`, `writeDepth`), mapped into clip space's -1
    // (near) to 1.
    this.depths = new Float32Array(vertices);
    this.piecesOf = new Int8Array(Math.max(count, 1)).fill(1);
    this.depthsChanged = true;
    const span = Math.max(count, 1) + 1;
    for (let slot = 0; slot < count; slot += 1) {
      const first = slot * STRIPS * columns * 2;
      this.depths.fill(1 - (2 * (slot + 0.5)) / span, first, first + STRIPS * columns * 2);
    }
    const quads = Math.max(columns - 1, 0);
    const mainIndices = new Uint32Array(count > 0 ? count * 2 * quads * 6 : 0);
    const insideIndices = new Uint32Array(count > 0 ? count * quads * 6 : 0);
    let mainAt = 0;
    let insideAt = 0;
    for (let slot = 0; slot < count; slot += 1) {
      for (let strip = 0; strip < STRIPS; strip += 1) {
        this.writeUvs(slot, strip, columns);
        const first = (slot * STRIPS + strip) * columns * 2;
        const indices = strip === 2 ? insideIndices : mainIndices;
        let at = strip === 2 ? insideAt : mainAt;
        // From the tail to the nose, so the front covers the back where a
        // body lies over itself.
        for (let c = columns - 1; c > 0; c -= 1) {
          const a = first + c * 2;
          const b = first + (c - 1) * 2;
          indices.set([a, a + 1, b, a + 1, b + 1, b], at);
          at += 6;
        }
        if (strip === 2) insideAt = at;
        else mainAt = at;
      }
    }
    const usage = BufferUsage.VERTEX | BufferUsage.COPY_DST;
    this.positionBuffer = new Buffer({ data: this.positions, usage, label: 'crawler-positions' });
    this.colorBuffer = new Buffer({ data: this.colors, usage, label: 'crawler-colors' });
    this.uvBuffer = new Buffer({ data: this.uvs, usage, label: 'crawler-uvs' });
    this.depthBuffer = new Buffer({ data: this.depths, usage, label: 'crawler-depths' });
    const attributes = {
      aPosition: { buffer: this.positionBuffer, format: 'float32x2' as const },
      aUV: { buffer: this.uvBuffer, format: 'float32x2' as const },
      aColor: { buffer: this.colorBuffer, format: 'unorm8x4' as const },
      aDepth: { buffer: this.depthBuffer, format: 'float32' as const },
    };
    const indexUsage = BufferUsage.INDEX | BufferUsage.COPY_DST;
    this.hollowIndices = new Buffer({ data: insideIndices, usage: indexUsage, label: 'crawler-inside-indices' });
    return {
      main: new Geometry({ attributes, indexBuffer: new Buffer({ data: mainIndices, usage: indexUsage, label: 'crawler-indices' }) }),
      inside: new Geometry({ attributes, indexBuffer: this.hollowIndices }),
    };
  }
}
