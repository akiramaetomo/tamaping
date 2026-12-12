import { CanvasSource, Container, Particle, ParticleContainer, Rectangle, Sprite, Texture } from 'pixi.js';
import {
  RAY_TEXTURE_RADIUS,
  TRAIL_HEAD_RADIUS,
  TRAIL_HEAD_X,
  TRAIL_TEXTURE_WIDTH,
  rayTexture,
  redrawRayTexture,
  starPath,
  trailTexture,
} from './fxTextures';
import { AFTERGLOW_BAND_WIDTH, AFTERGLOW_STAMP_RADIUS, afterglowStampTextures } from './afterglow';
import { FishMesh } from './fishMesh';
import { RayMesh } from './rayMesh';
import {
  AFTERGLOW_MAX_SECONDS,
  afterglowLife,
  afterglowTint,
  bodyRotates,
  followDirection,
  hasSolidBody,
  rayAlpha,
  rayScale,
  rayShapeExponent,
  bodyAlpha,
  scaledAlpha,
  SPIN_MARK_ALPHA,
  SPIN_MARK_LENGTH,
  SPIN_MARK_WIDTH,
  shapeRotation,
  showsSpinMark,
  sparkleScale,
  speedFactor,
  trailAlpha,
  trailLength,
} from './motionFx';
import { particleColor } from './particleColors';
import { skinPicture, type SkinPicture } from './ballSkin';
import {
  type DotMarbleColor,
  type DotMarbleName,
  DOT_MARBLE_TEXTURE_SIZE,
  dotMarbleColorFor,
  dotMarblePictures,
  dotMarbleTextureSize,
} from './dotMarble';
import type { SkinPixels } from './skinPaint';
import { RECIPE_SKIN_NAMES, type RecipeSkinName } from './recipeSkin';
import { type DotRecipeAtlas, dotLook, dotRecipePictures, newDotSkinSeed } from './dotRecipeSkin';
import { FX_RANGES, type BodyShape, type RayDrawing, type ShapeTurn } from '../sim/settings';

// The Particles' `Opacity` slider top, where a dot is fully opaque.
const PARTICLE_OPACITY_MAX = FX_RANGES.particleShapeOpacity[1];

// `sparkle` hides the body batch and draws an additive X per dot instead.
export type ParticleShape = BodyShape;

// Shape `Opacity` and the Tail `Opacity` / `Length` multipliers.
export type ParticleLayerTuning = {
  opacity: number;
  shapeCurve: number;
  trailOpacity: number;
  trailLength: number;
};

// Large enough that Size 100 at Pixi resolution 2 stays sharp; mipmaps keep
// small dots from shimmering.
const TEXTURE_SIZE = 512;
// Leaves a texel border so the antialiased edge is not clipped.
const TEXTURE_RADIUS = TEXTURE_SIZE / 2 - 2;
const STAR_SCALE = 1.3;
const STAR_INNER_RATIO = 0.48;
const EFFECT_PROPERTIES = { position: true, vertex: true, color: true, rotation: true, uvs: false };
// A dot that moved further than this many radii in one frame was placed
// (Reset, formations, resize), not moving, and leaves no glow.
const AFTERGLOW_MAX_STEP_RADII = 12;
// Half-width of a five-point star across any direction, against its outer
// radius (about sin 72 degrees); the band along a star's step is this wide,
// so the points do not stick out of the trail as teeth.
const STAR_SPAN = Math.sin((2 * Math.PI) / 5);

// Particle bodies as sprites in one ParticleContainer. Per particle, each
// frame updates only position, scale and color (tint + alpha). Rotation is a
// static property, uploaded each frame only while the shape turns. `Fish`
// replaces the body batch with one bending mesh (fishMesh.ts). The optional
// effects add a trail container under the bodies and an additive ray
// container above them; each is hidden, and not updated, while off. The
// afterglow's stamps and footprints live in `stamps`, `prestamps` and
// `erasers`, which the afterglow buffer draws (afterglow.ts).
export class SpriteParticleLayer {
  readonly view = new Container();
  readonly stamps = new Container();
  readonly prestamps = new Container();
  readonly erasers = new Container();
  private readonly fillTexture = circleTexture(100);
  private readonly halo = new Sprite(this.fillTexture);
  private readonly body: ParticleContainer<Particle>;
  private readonly bodyTexture: Texture<CanvasSource>;
  private readonly trailTexture = trailTexture();
  private readonly rayTexture = rayTexture();
  private readonly trails = new ParticleContainer<Particle>({
    texture: this.trailTexture,
    dynamicProperties: EFFECT_PROPERTIES,
  });
  private readonly rays = new ParticleContainer<Particle>({
    texture: this.rayTexture,
    dynamicProperties: EFFECT_PROPERTIES,
  });
  // `Sparkle` bodies: the ray texture with its own curve, at a fixed size.
  private sparkleCurve = -0.75;
  private readonly sparkleTexture = rayTexture(rayShapeExponent(this.sparkleCurve));
  private readonly sparkles = new ParticleContainer<Particle>({
    texture: this.sparkleTexture,
    dynamicProperties: EFFECT_PROPERTIES,
  });
  private opacity = 1;
  private trailOpacity = 1;
  private trailLengthScale = 1;
  private readonly dirX: number[] = [];
  private readonly dirY: number[] = [];
  // Afterglow, created on first use. Each dot stamps a band from its last
  // position to here; its opacity is the glow's life (afterglow.ts).
  // Circles cut out full discs, since a moving ring sweeps its inside too;
  // stars cut out the star. `none` has no body to cut out, so it draws a
  // stroke instead: a band and a round head whose width follows speed, so a
  // still dot leaves nothing.
  private afterglowLayers: AfterglowLayers | null = null;
  private readonly lastX: number[] = [];
  private readonly lastY: number[] = [];
  private afterglow = false;
  // World units added to each cut-out's radius (negative: just inside the
  // body's edge, so no dark seam shows between body and glow).
  private eraseGrow = 0;
  // Created on first use of the `Fish` shape.
  private fishMesh: FishMesh | null = null;
  private rimWidthPercent: number;
  private shape: ParticleShape = 'circle';
  private shapeTurn: ShapeTurn = 'off';
  private raysTurn = false;
  private raysCurve = -0.75;
  // Dot Rays: one instanced mesh that hugs each X (`mesh`, rayMesh.ts), or
  // one square sprite per dot (`quad`, `?rays=quad`, the drawing up to
  // 0.3.0). `raysOn` is the Rays setting, whichever draws them.
  private readonly rayMesh: RayMesh | null;
  private raysOn = false;
  // Device pixels per world unit, for the ray mesh's margin and the fill.
  private pixelsPerUnit = 1;
  // The dots' marble prototype (`?pskin=`): a pattern turned with each dot's
  // own angle and a light that never turns, each in its own container (a
  // ParticleContainer draws from one texture source). Round dots only, as
  // on the Ball. Created on first use; a new design repaints the same
  // textures in place (see setRimWidth).
  private skin: DotSkinLayers | null = null;
  private skinName: DotSkinName | null = null;
  // A recipe skin's draw (`dotRecipeSkin.ts`): which dot shows which stone.
  // Drawn anew when the skin is drawn fresh, unless fixed (`?pseed=`).
  private skinSeed = newDotSkinSeed();
  private fixedSkinSeed: number | null = null;
  // How long the last painting took, for the overlay (`paint=`).
  private skinPaintMs = 0;
  private skinColor: DotMarbleColor = 'tint';
  private skinGloss = true;
  // The texels across the pictures are painted at, chosen from the size the
  // dots are drawn (`dotMarbleTextureSize`).
  private skinSize = DOT_MARBLE_TEXTURE_SIZE;
  // The largest dot radius this frame (`Size spread`); the skin is painted
  // for it, so dots of many sizes do not repaint it. 0: each dot's own.
  private skinRadius = 0;

  constructor(rimWidthPercent: number, readonly rayDrawing: RayDrawing = 'mesh') {
    this.rimWidthPercent = rimWidthPercent;
    this.bodyTexture = circleTexture(rimWidthPercent);
    this.body = new ParticleContainer<Particle>({
      texture: this.bodyTexture,
      dynamicProperties: { position: true, vertex: true, color: true, rotation: false, uvs: false },
    });
    this.halo.anchor.set(0.5);
    this.halo.visible = false;
    this.trails.visible = false;
    this.rays.visible = false;
    this.rays.blendMode = 'add';
    this.sparkles.visible = false;
    this.sparkles.blendMode = 'add';
    this.view.addChild(this.halo, this.trails, this.body, this.sparkles, this.rays);
    this.rayMesh = rayDrawing === 'mesh' ? new RayMesh(this.rayTexture) : null;
    if (this.rayMesh) {
      this.rayMesh.view.visible = false;
      this.view.addChild(this.rayMesh.view);
    }
  }

  setTuning(tuning: ParticleLayerTuning) {
    this.opacity = tuning.opacity;
    this.trailOpacity = tuning.trailOpacity;
    this.trailLengthScale = tuning.trailLength;
    if (this.sparkleCurve !== tuning.shapeCurve) {
      this.sparkleCurve = tuning.shapeCurve;
      redrawRayTexture(this.sparkleTexture, rayShapeExponent(tuning.shapeCurve));
    }
  }

  // `grow` is in world units; see eraseGrow.
  setAfterglow(on: boolean, grow = 0) {
    this.eraseGrow = grow;
    if (this.afterglow === on) {
      return;
    }
    this.afterglow = on;
    if (on && !this.afterglowLayers) {
      this.afterglowLayers = this.createAfterglowLayers();
    }
    this.resetAfterglow();
  }

  private createAfterglowLayers(): AfterglowLayers {
    const container = (texture: Texture) =>
      new ParticleContainer<Particle>({ texture, dynamicProperties: EFFECT_PROPERTIES });
    const textures = afterglowStampTextures();
    const layers = {
      heads: container(textures.disc),
      bands: container(textures.band),
      discFootprints: container(this.fillTexture),
      starFootprints: container(this.bodyTexture),
    };
    this.stamps.addChild(layers.bands, layers.heads);
    this.erasers.addChild(layers.discFootprints, layers.starFootprints);
    return layers;
  }

  // Empties the stamps and shows the ones for the current shape. The fish
  // stamps its own mesh, so it needs no band.
  private resetAfterglow() {
    this.lastX.length = 0;
    this.lastY.length = 0;
    const layers = this.afterglowLayers;
    if (layers) {
      const on = this.afterglow;
      for (const container of Object.values(layers)) {
        container.removeParticles();
      }
      layers.bands.visible = on && this.shape !== 'fish';
      layers.heads.visible = on && !hasSolidBody(this.shape);
      layers.discFootprints.visible = on && this.shape === 'circle';
      layers.starFootprints.visible = on && this.shape === 'star';
    }
    if (this.fishMesh && (this.afterglow || this.fishMesh.hasAfterglow)) {
      const { stamp, footprint } = this.fishMesh.afterglowViews();
      if (!stamp.parent) {
        this.prestamps.addChild(stamp);
        this.erasers.addChild(footprint);
      }
      stamp.visible = this.afterglow && this.shape === 'fish';
      footprint.visible = stamp.visible;
    }
  }

  setEffects(rays: boolean, trail: boolean, raysTurn: boolean, raysCurve: number) {
    this.raysTurn = raysTurn;
    if (this.raysCurve !== raysCurve) {
      this.raysCurve = raysCurve;
      redrawRayTexture(this.rayTexture, rayShapeExponent(raysCurve));
    }
    this.raysOn = rays;
    this.rays.visible = rays && !this.rayMesh;
    if (this.rayMesh) {
      this.rayMesh.view.visible = rays;
    }
    this.trails.visible = trail;
    if (!rays) {
      this.rays.removeParticles();
    }
    if (!trail) {
      this.trails.removeParticles();
    }
  }

  setShape(shape: ParticleShape, turn: ShapeTurn) {
    const wasTurning = this.bodyTurns;
    const hadMark = this.spinMark;
    this.shapeTurn = turn;
    if (this.shape === shape && hadMark !== this.spinMark) {
      this.redrawBody();
    }
    if (this.shape !== shape) {
      this.shape = shape;
      this.updateBodyViews();
      this.sparkles.visible = shape === 'sparkle';
      if (!this.sparkles.visible) {
        this.sparkles.removeParticles();
      }
      if (shape === 'fish' && !this.fishMesh) {
        this.fishMesh = new FishMesh();
        this.view.addChildAt(this.fishMesh.view, this.view.getChildIndex(this.body) + 1);
      }
      if (this.fishMesh) {
        this.fishMesh.view.visible = shape === 'fish';
      }
      this.redrawBody();
      this.resetAfterglow();
    }
    // Bodies are drawn with rotation 0 from now on; upload that once.
    if (wasTurning && !this.bodyTurns) {
      for (const particle of this.body.particleChildren) {
        particle.rotation = 0;
      }
      this.body.update();
    }
  }

  // `name` null: today's dots. `gloss` false leaves out the highlight. A
  // recipe skin chosen anew (another design before) is a fresh draw.
  setSkin(name: DotSkinName | null, wanted: DotMarbleColor, gloss = true) {
    const color = !name ? wanted : isRecipeSkinName(name) ? 'own' : dotMarbleColorFor(name, wanted);
    if (name === this.skinName && color === this.skinColor && gloss === this.skinGloss) {
      return;
    }
    if (name !== this.skinName) {
      this.skinSeed = this.fixedSkinSeed ?? newDotSkinSeed();
    }
    this.skinName = name;
    this.skinColor = color;
    this.skinGloss = gloss;
    this.paintSkin();
    this.updateBodyViews();
  }

  // A new draw of which dot shows which stone (a preset opened); `fixed`
  // (`?pseed=`) keeps one draw for checks. Nothing to draw anew on a
  // design without variants.
  drawSkinAnew() {
    this.skinSeed = this.fixedSkinSeed ?? newDotSkinSeed();
    if (this.skinName && isRecipeSkinName(this.skinName)) {
      this.paintSkin();
    }
  }

  fixSkinSeed(seed: number | null) {
    this.fixedSkinSeed = seed;
    if (seed !== null && seed !== this.skinSeed) {
      this.drawSkinAnew();
    }
  }

  // Paints the current design at `skinSize`, into the same textures once
  // they exist (see setRimWidth for why they are not replaced).
  private paintSkin() {
    if (!this.skinName) {
      return;
    }
    const started = performance.now();
    if (isRecipeSkinName(this.skinName)) {
      this.paintRecipeSkin(this.skinName);
      this.skinPaintMs = performance.now() - started;
      return;
    }
    const pictures = dotMarblePictures(this.skinName, this.skinColor, this.skinSize, this.skinGloss);
    // A design without milk keeps a clear picture, so the texture stays.
    const milk = pictures.milk ?? clearPicture(pictures.pattern.size, pictures.pattern.discRadius);
    if (this.skin) {
      repaint(this.skin.pattern, pictures.pattern);
      repaint(this.skin.milk, milk);
      repaint(this.skin.light, pictures.light);
    } else {
      this.skin = this.createSkinLayers(skinPicture(pictures.pattern), skinPicture(milk), skinPicture(pictures.light));
    }
    this.skin.hasMilk = pictures.milk !== null;
    this.setStones(this.skin, null);
    this.skinPaintMs = performance.now() - started;
  }

  // A recipe: the stones side by side in the pattern's picture, each dot
  // showing one through its own frame; no milk.
  private paintRecipeSkin(name: RecipeSkinName) {
    const pictures = dotRecipePictures(name, this.skinSize, this.skinSeed, this.skinGloss);
    const atlas = pictures.pattern;
    const clear = clearPicture(this.skinSize, pictures.light.discRadius);
    if (this.skin) {
      repaintAtlas(this.skin.pattern, atlas);
      repaint(this.skin.milk, clear);
      repaint(this.skin.light, pictures.light);
    } else {
      const pattern = skinPicture(clear);
      repaintAtlas(pattern, atlas);
      this.skin = this.createSkinLayers(pattern, skinPicture(clear), skinPicture(pictures.light));
    }
    this.skin.hasMilk = false;
    this.setStones(this.skin, atlas);
  }

  // The frames of the stones in the pattern's picture (null: one picture
  // for all dots). The dots take their frames again on the next frame.
  private setStones(skin: DotSkinLayers, atlas: DotRecipeAtlas | null) {
    for (const frame of skin.stones ?? []) {
      frame.destroy(false);
    }
    skin.stones = atlas
      ? Array.from({ length: atlas.count }, (_, index) => new Texture({
        source: skin.pattern.texture.source,
        frame: new Rectangle((index % atlas.columns) * atlas.cell, Math.floor(index / atlas.columns) * atlas.cell, atlas.cell, atlas.cell),
      }))
      : null;
    skin.stoneDiscRadius = atlas?.discRadius ?? 0;
    for (const particle of skin.patterns.particleChildren) {
      particle.texture = skin.pattern.texture;
    }
    skin.patterns.update();
  }

  // For the debug overlay: `<design>:<tint|own>`, or null while off.
  get skinLabel() {
    if (!this.skinName) {
      return null;
    }
    const gloss = this.skinGloss ? '' : ' gloss=off';
    const stones = this.skin?.stones;
    const label = stones
      ? `recipe:${this.skinName}${gloss} variants=${stones.length} seed=${this.skinSeed} texels=${this.skinSize} paint=${Math.round(this.skinPaintMs)}ms`
      : `${this.skinName}:${this.skinColor}${gloss} texels=${this.skinSize}`;
    return this.shape === 'circle' ? label : `${label} (not drawn: ${this.shape})`;
  }

  private get skinActive() {
    return this.skinName !== null && this.shape === 'circle';
  }

  private createSkinLayers(pattern: SkinPicture, milk: SkinPicture, light: SkinPicture): DotSkinLayers {
    // No blending between mip levels: it softened small dots (as for the
    // plain body, circleTexture).
    pattern.texture.source.mipmapFilter = 'nearest';
    milk.texture.source.mipmapFilter = 'nearest';
    light.texture.source.mipmapFilter = 'nearest';
    const layers: DotSkinLayers = {
      pattern,
      milk,
      light,
      hasMilk: false,
      patterns: new ParticleContainer<Particle>({ texture: pattern.texture, dynamicProperties: EFFECT_PROPERTIES }),
      milks: new ParticleContainer<Particle>({ texture: milk.texture, dynamicProperties: EFFECT_PROPERTIES }),
      lights: new ParticleContainer<Particle>({
        texture: light.texture,
        dynamicProperties: { ...EFFECT_PROPERTIES, rotation: false },
      }),
      stones: null,
      stoneDiscRadius: 0,
    };
    const at = this.view.getChildIndex(this.body) + 1;
    this.view.addChildAt(layers.patterns, at);
    this.view.addChildAt(layers.milks, at + 1);
    this.view.addChildAt(layers.lights, at + 2);
    return layers;
  }

  // The plain body batch shows for circles and stars unless a skin draws
  // the circles.
  private updateBodyViews() {
    const skinned = this.skinActive;
    this.body.visible = (this.shape === 'circle' || this.shape === 'star') && !skinned;
    if (this.skin) {
      const milky = skinned && this.skin.hasMilk;
      this.skin.patterns.visible = skinned;
      this.skin.milks.visible = milky;
      this.skin.lights.visible = skinned;
      if (!skinned) {
        this.skin.patterns.removeParticles();
        this.skin.lights.removeParticles();
      }
      if (!milky) {
        this.skin.milks.removeParticles();
      }
    }
  }

  private get bodyTurns() {
    return bodyRotates(this.shape, this.shapeTurn);
  }

  private get spinMark() {
    return showsSpinMark(this.shape, this.shapeTurn);
  }

  // The rim width is global, not per particle, so one body texture serves all
  // dots. It is redrawn in place: destroying a texture that the shared
  // particle shader still binds also destroys that shader's bind group.
  setRimWidth(percent: number) {
    if (this.rimWidthPercent === percent) {
      return;
    }

    this.rimWidthPercent = percent;
    this.redrawBody();
  }

  private redrawBody() {
    if (this.shape === 'sparkle') {
      return;
    }
    if (this.shape === 'fish') {
      this.fishMesh?.draw(this.rimWidthPercent);
      return;
    }
    drawShape(this.bodyTexture.source.resource as HTMLCanvasElement, this.rimWidthPercent, this.shape, this.spinMark);
    this.bodyTexture.source.update();
  }

  // Device pixels per world unit (view scale times renderer resolution).
  setPixelScale(pixelsPerUnit: number) {
    this.pixelsPerUnit = pixelsPerUnit;
  }

  // The largest dot radius this frame, for the skin's painted size.
  setSkinRadius(radius: number) {
    this.skinRadius = radius > 0 ? radius : 0;
  }

  // Rays fill this frame in device pixels: what was drawn, and what square
  // sprites would draw. Null while dot Rays are off.
  get rayFill() {
    if (!this.raysOn) {
      return null;
    }
    if (this.rayMesh) {
      return this.rayMesh.fill(this.pixelsPerUnit);
    }
    let radiusSquares = 0;
    for (const ray of this.rays.particleChildren) {
      const radius = ray.scaleX * RAY_TEXTURE_RADIUS;
      radiusSquares += radius * radius;
    }
    const square = 4 * radiusSquares * this.pixelsPerUnit * this.pixelsPerUnit;
    return { drawn: square, square };
  }

  setCount(count: number) {
    if (this.raysOn && this.rayMesh) {
      this.rayMesh.begin(count, this.pixelsPerUnit);
    }
    if (this.dirX.length > count) {
      this.dirX.length = count;
      this.dirY.length = count;
    }
    if (this.lastX.length > count) {
      this.lastX.length = count;
      this.lastY.length = count;
    }
    const afterglow = this.afterglowLayers ? Object.values(this.afterglowLayers) : [];
    const skin = this.skin ? [this.skin.patterns, this.skin.milks, this.skin.lights] : [];
    for (const container of [this.trails, this.rays, this.sparkles, ...afterglow, ...skin]) {
      if (container.particleChildren.length > count) {
        container.removeParticles(count);
      }
    }

    // Called once per frame before the particles are set, so this marks the
    // rotations set below for upload.
    if (this.bodyTurns && this.body.visible) {
      this.body.update();
    }
    if (this.shape === 'fish') {
      this.fishMesh?.setCount(count);
    }

    const particles = this.body.particleChildren;
    if (particles.length > count) {
      this.body.removeParticles(count);
      return;
    }

    while (particles.length < count) {
      this.body.addParticle(
        new Particle({ texture: this.bodyTexture, anchorX: 0.5, anchorY: 0.5 }),
      );
    }
  }

  setParticle(
    index: number,
    x: number,
    y: number,
    radius: number,
    color: number,
    alpha: number,
    vx = 0,
    vy = 0,
    speed = 0,
    angle = 0,
  ) {
    const turning = this.bodyTurns;
    const spin = this.shapeTurn === 'spin';
    const fish = this.shape === 'fish' ? this.fishMesh : null;
    if (!this.trails.visible && !this.raysOn && !turning && !fish) {
      this.setBody(index, x, y, radius, color, alpha, 0, speed, angle);
      return;
    }

    const factor = speedFactor(speed);
    // Spin turns the body by its own angle; the smoothed heading is still
    // needed for the trail and the rays.
    const heading = this.trails.visible || this.raysOn || (turning && !spin)
      ? this.smoothedHeading(index, vx, vy, speed, factor)
      : 0;
    if (fish) {
      const life = this.afterglow ? afterglowLife(speed, radius) / AFTERGLOW_MAX_SECONDS : 0;
      fish.setFish(
        index,
        x,
        y,
        radius,
        particleColor(color, bodyAlpha(alpha, this.opacity, PARTICLE_OPACITY_MAX)),
        factor,
        turning ? (spin ? angle : heading) : null,
        life,
      );
    } else {
      this.setBody(index, x, y, radius, color, alpha, shapeRotation(this.shape, this.shapeTurn, heading, angle), speed, angle);
    }
    if (this.trails.visible) {
      const trail = effectParticle(
        this.trails,
        index,
        this.trailTexture,
        TRAIL_HEAD_X / TRAIL_TEXTURE_WIDTH,
      );
      trail.x = x;
      trail.y = y;
      trail.rotation = heading;
      trail.scaleX = trailLength(factor, radius, this.trailLengthScale) / TRAIL_HEAD_X;
      trail.scaleY = radius / TRAIL_HEAD_RADIUS;
      // The Tail has its own Opacity; it does not follow the shape's.
      trail.color = particleColor(color, scaledAlpha(trailAlpha(factor) * alpha, this.trailOpacity));
    }
    if (this.raysOn && this.rayMesh) {
      this.rayMesh.setRay(
        index,
        x,
        y,
        rayScale(factor, radius),
        this.raysTurn ? heading : 0,
        particleColor(color, rayAlpha(factor)),
      );
    } else if (this.raysOn) {
      const ray = effectParticle(this.rays, index, this.rayTexture, 0.5);
      const scale = rayScale(factor, radius) / RAY_TEXTURE_RADIUS;
      ray.x = x;
      ray.y = y;
      ray.rotation = this.raysTurn ? heading : 0;
      ray.scaleX = scale;
      ray.scaleY = scale;
      ray.color = particleColor(color, rayAlpha(factor));
    }
  }

  // Draws nothing for this dot this frame (a resting dot). Its afterglow
  // starts fresh where it shows again, so no band crosses the gap.
  hideParticle(index: number) {
    this.rayMesh?.hideRay(index);
    const skin = this.skin ? [this.skin.patterns, this.skin.milks, this.skin.lights] : [];
    for (const container of [this.body, this.trails, this.rays, this.sparkles, ...skin]) {
      const sprite = container.particleChildren[index];
      if (sprite) {
        sprite.scaleX = 0;
        sprite.scaleY = 0;
      }
    }
    const layers = this.afterglowLayers;
    if (layers) {
      for (const container of [layers.heads, layers.bands, layers.discFootprints, layers.starFootprints]) {
        const sprite = container.particleChildren[index];
        if (sprite) {
          sprite.scaleX = 0;
          sprite.scaleY = 0;
        }
      }
    }
    if (index < this.lastX.length) {
      this.lastX[index] = Number.NaN;
      this.lastY[index] = Number.NaN;
    }
    if (this.shape === 'fish') {
      this.fishMesh?.setFish(index, 0, 0, 0, 0, 0, null, 0);
    }
  }

  private setBody(
    index: number,
    x: number,
    y: number,
    radius: number,
    color: number,
    alpha: number,
    rotation: number,
    speed: number,
    angle: number,
  ) {
    const bodyOpacity = bodyAlpha(alpha, this.opacity, PARTICLE_OPACITY_MAX);
    const packed = particleColor(color, bodyOpacity);
    if (this.afterglow) {
      this.setAfterglowDot(index, x, y, radius, rotation, color, speed);
    }
    if (this.sparkles.visible) {
      const sparkle = effectParticle(this.sparkles, index, this.sparkleTexture, 0.5);
      const scale = sparkleScale(radius) / RAY_TEXTURE_RADIUS;
      sparkle.x = x;
      sparkle.y = y;
      sparkle.rotation = rotation;
      sparkle.scaleX = scale;
      sparkle.scaleY = scale;
      sparkle.color = packed;
      return;
    }
    if (this.skin && this.skinActive) {
      // Painted for the largest dot, so this repaints at most once a frame,
      // and only when Size, Size spread or the view scale crosses a step.
      const size = dotMarbleTextureSize(2 * (this.skinRadius || radius) * this.pixelsPerUnit);
      if (size !== this.skinSize) {
        this.skinSize = size;
        this.paintSkin();
      }
      this.setSkinDot(this.skin, index, x, y, radius, packed, bodyOpacity, angle);
      return;
    }
    if (!this.body.visible) {
      return;
    }
    const particle = this.body.particleChildren[index];
    const scale = radius / bodyRadiusTexels(this.shape);
    particle.x = x;
    particle.y = y;
    particle.rotation = rotation;
    particle.scaleX = scale;
    particle.scaleY = scale;
    particle.color = packed;
  }

  // A skinned dot turns with its own physical angle, whatever `Turn` says.
  // Way A multiplies the grey pattern by the dot's colour; way B keeps the
  // marble's own colours. The light is white and never turns.
  private setSkinDot(
    skin: DotSkinLayers,
    index: number,
    x: number,
    y: number,
    radius: number,
    packed: number,
    alpha: number,
    angle: number,
  ) {
    const white = particleColor(0xffffff, alpha);
    const pattern = effectParticle(skin.patterns, index, skin.pattern.texture, 0.5);
    if (skin.stones) {
      // A recipe: this dot's own stone, turned and perhaps mirrored. Frames
      // are static in the batch, so a changed one is uploaded once.
      const look = dotLook(this.skinSeed, index, skin.stones.length);
      const stone = skin.stones[look.variant];
      if (pattern.texture !== stone) {
        pattern.texture = stone;
        skin.patterns.update();
      }
      const scale = radius / skin.stoneDiscRadius;
      pattern.x = x;
      pattern.y = y;
      pattern.rotation = angle + look.turn;
      pattern.scaleX = look.mirror ? -scale : scale;
      pattern.scaleY = scale;
      pattern.color = white;
    } else {
      if (pattern.texture !== skin.pattern.texture) {
        pattern.texture = skin.pattern.texture;
        skin.patterns.update();
      }
      const scale = radius / skin.pattern.discRadius;
      pattern.x = x;
      pattern.y = y;
      pattern.rotation = angle;
      pattern.scaleX = scale;
      pattern.scaleY = scale;
      pattern.color = this.skinColor === 'tint' ? packed : white;
    }
    if (skin.hasMilk) {
      const milk = effectParticle(skin.milks, index, skin.milk.texture, 0.5);
      milk.x = x;
      milk.y = y;
      const milkScale = radius / skin.milk.discRadius;
      milk.rotation = angle;
      milk.scaleX = milkScale;
      milk.scaleY = milkScale;
      milk.color = white;
    }
    const light = effectParticle(skin.lights, index, skin.light.texture, 0.5);
    const lightScale = radius / skin.light.discRadius;
    light.x = x;
    light.y = y;
    light.scaleX = lightScale;
    light.scaleY = lightScale;
    light.color = white;
  }

  // Stamps a band from the last position to here, and cuts out the
  // footprint here. A new dot starts where it is, so it stamps nothing.
  private setAfterglowDot(
    index: number,
    x: number,
    y: number,
    radius: number,
    rotation: number,
    color: number,
    speed: number,
  ) {
    const layers = this.afterglowLayers;
    if (!layers) {
      return;
    }
    const star = this.shape === 'star';
    const footprints = star ? layers.starFootprints : layers.discFootprints;
    const texels = star ? bodyRadiusTexels('star') : TEXTURE_RADIUS;
    const fresh = index >= this.lastX.length || Number.isNaN(this.lastX[index]);
    const lastX = fresh ? x : this.lastX[index];
    const lastY = fresh ? y : this.lastY[index];
    this.lastX[index] = x;
    this.lastY[index] = y;

    // A jump leaves nothing where the dot was.
    const dx = x - lastX;
    const dy = y - lastY;
    const step = Math.hypot(dx, dy);
    const moved = step <= radius * AFTERGLOW_MAX_STEP_RADII;
    // Opacity carries the glow's life. Without a body, the stroke also gets
    // a round head here. With a body, the bands alone make the trail: a dot
    // moves less than its size per frame, and a disc at each joint, one
    // frame fresher than the bands, showed as beads.
    const outline = hasSolidBody(this.shape);
    const width = outline ? 1 : speedFactor(speed);
    const life = afterglowLife(speed, radius);
    const glow = particleColor(afterglowTint(color, life), life / AFTERGLOW_MAX_SECONDS);
    if (!outline) {
      const head = effectParticle(layers.heads, index, layers.heads.texture, 0.5);
      head.x = x;
      head.y = y;
      head.scaleX = (radius * width) / AFTERGLOW_STAMP_RADIUS;
      head.scaleY = head.scaleX;
      head.color = glow;
    }

    const band = effectParticle(layers.bands, index, layers.bands.texture, 0);
    band.x = lastX;
    band.y = lastY;
    band.rotation = Math.atan2(dy, dx);
    band.scaleX = moved ? step / AFTERGLOW_BAND_WIDTH : 0;
    band.scaleY = (star ? radius * STAR_SCALE * STAR_SPAN : radius * width) / AFTERGLOW_STAMP_RADIUS;
    band.color = glow;

    if (!outline) {
      return;
    }
    const footprint = effectParticle(footprints, index, footprints.texture, 0.5);
    footprint.x = x;
    footprint.y = y;
    footprint.rotation = rotation;
    footprint.scaleX = (radius + this.eraseGrow) / texels;
    footprint.scaleY = footprint.scaleX;
  }

  // Called once per frame after the particles are set.
  finishFrame() {
    if (this.shape === 'fish') {
      this.fishMesh?.finishFrame();
    }
    if (this.raysOn) {
      this.rayMesh?.finishFrame();
    }
  }

  // Per-dot travel direction that turns slowly near rest, so the X and the
  // tail of an almost still dot do not flicker with contact noise.
  private smoothedHeading(index: number, vx: number, vy: number, speed: number, factor: number) {
    const dirX = this.dirX;
    const dirY = this.dirY;
    if (index >= dirX.length) {
      const fresh = speed > 0;
      dirX[index] = fresh ? vx / speed : 1;
      dirY[index] = fresh ? vy / speed : 0;
    } else {
      [dirX[index], dirY[index]] = followDirection(dirX[index], dirY[index], vx, vy, speed, factor);
    }
    return Math.atan2(dirY[index], dirX[index]);
  }

  // The No.1 leader halo, drawn under every body.
  setHalo(visible: boolean, x = 0, y = 0, radius = 0, color = 0xffffff, alpha = 1) {
    // Every shape draws something at the dot, so the halo always marks it.
    this.halo.visible = visible;
    if (!this.halo.visible) {
      return;
    }

    this.halo.position.set(x, y);
    this.halo.scale.set(radius / TEXTURE_RADIUS);
    this.halo.tint = color;
    this.halo.alpha = alpha;
  }

  destroy() {
    // The fish mesh destroys its own afterglow views first.
    this.fishMesh?.destroy();
    for (const layer of [this.stamps, this.prestamps, this.erasers]) {
      layer.destroy({ children: true });
    }
    this.view.destroy({ children: true });
    this.bodyTexture.destroy(true);
    this.fillTexture.destroy(true);
    this.trailTexture.destroy(true);
    this.rayTexture.destroy(true);
    this.sparkleTexture.destroy(true);
    for (const frame of this.skin?.stones ?? []) {
      frame.destroy(false);
    }
    this.skin?.pattern.texture.destroy(true);
    this.skin?.milk.texture.destroy(true);
    this.skin?.light.texture.destroy(true);
  }
}

// Texels per physics radius. A star whose points touch the physics radius
// looks smaller than the dot, so its points reach a little past it.
function bodyRadiusTexels(shape: ParticleShape) {
  return shape === 'star' ? TEXTURE_RADIUS / STAR_SCALE : TEXTURE_RADIUS;
}

// `milk`: white over the tinted pattern, turning with it (`dotMarble.ts`);
// drawn only while the design has it (`hasMilk`).
// `stones`: for a recipe skin, the frames of its stones in `pattern`'s
// picture (an atlas), each disc `stoneDiscRadius` texels in radius; null
// for a design drawn from one picture.
type DotSkinLayers = {
  pattern: SkinPicture;
  milk: SkinPicture;
  light: SkinPicture;
  hasMilk: boolean;
  patterns: ParticleContainer<Particle>;
  milks: ParticleContainer<Particle>;
  lights: ParticleContainer<Particle>;
  stones: Texture[] | null;
  stoneDiscRadius: number;
};

// The designs the dots can show: the simple marbles and the recipe skins.
export type DotSkinName = DotMarbleName | RecipeSkinName;

function isRecipeSkinName(name: DotSkinName): name is RecipeSkinName {
  return (RECIPE_SKIN_NAMES as readonly string[]).includes(name);
}

// A fully clear picture, for the milk of a design without it.
function clearPicture(size: number, discRadius: number): SkinPixels {
  return { size, discRadius, rgba: new Uint8ClampedArray(size * size * 4) };
}

// Paints new pixels into a skin texture's own canvas, resized to them; the
// texture's frame follows the source's size.
function repaint(picture: SkinPicture, pixels: SkinPixels) {
  const source = picture.texture.source;
  source.resize(pixels.size, pixels.size, 1);
  const canvas = source.resource as HTMLCanvasElement;
  canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(pixels.rgba), pixels.size, pixels.size), 0, 0);
  picture.discRadius = pixels.discRadius;
  source.update();
}

// The same for the stones of a recipe skin: a picture that need not be
// square.
function repaintAtlas(picture: SkinPicture, atlas: DotRecipeAtlas) {
  const source = picture.texture.source;
  source.resize(atlas.width, atlas.height, 1);
  const canvas = source.resource as HTMLCanvasElement;
  canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(atlas.rgba), atlas.width, atlas.height), 0, 0);
  picture.discRadius = atlas.discRadius;
  source.update();
}

type AfterglowLayers = {
  heads: ParticleContainer<Particle>;
  bands: ParticleContainer<Particle>;
  discFootprints: ParticleContainer<Particle>;
  starFootprints: ParticleContainer<Particle>;
};

// Effect sprites are created on first use, so they cost nothing until the
// effect is turned on.
function effectParticle(
  container: ParticleContainer<Particle>,
  index: number,
  texture: Texture,
  anchorX: number,
) {
  const particles = container.particleChildren;
  while (particles.length <= index) {
    container.addParticle(new Particle({ texture, anchorX, anchorY: 0.5 }));
  }
  return particles[index];
}

// White disc, or an inside-only ring of the given width for Rim width < 100%,
// matching the old Graphics stroke that spans radius - rimWidth .. radius.
function circleTexture(rimWidthPercent: number) {
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  drawShape(canvas, rimWidthPercent, 'circle');

  const source = new CanvasSource({
    resource: canvas,
    autoGenerateMipmaps: true,
    scaleMode: 'linear',
  });
  // Trilinear blending between mip levels softened small dots' edges.
  source.mipmapFilter = 'nearest';
  return new Texture({ source });
}

function drawShape(canvas: HTMLCanvasElement, rimWidthPercent: number, shape: ParticleShape, spinMark = false) {
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('2D canvas is not available for particle textures');
  }

  const center = TEXTURE_SIZE / 2;
  const innerRadius = TEXTURE_RADIUS * (1 - rimWidthPercent / 100);
  context.clearRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  context.fillStyle = '#ffffff';
  context.beginPath();
  if (shape === 'star') {
    // Rim: a smaller concentric star cut out of the larger one.
    starPath(context, center, center, TEXTURE_RADIUS, STAR_INNER_RATIO);
    if (rimWidthPercent < 100) {
      starPath(context, center, center, innerRadius, STAR_INNER_RATIO);
    }
  } else {
    context.arc(center, center, TEXTURE_RADIUS, 0, Math.PI * 2);
    if (rimWidthPercent < 100) {
      context.moveTo(center + innerRadius, center);
      context.arc(center, center, innerRadius, 0, Math.PI * 2, true);
    }
  }
  context.fill('evenodd');
  if (spinMark && shape === 'circle') {
    drawSpinMark(context, center, rimWidthPercent < 100);
  }
}

// The circle's spoke, from the centre toward +x (rotation 0). On a filled
// disc it is a dimmer slot; on a ring it is filled across the hollow, so the
// ring reads as a one-spoke wheel. Both stay inside the disc.
function drawSpinMark(context: CanvasRenderingContext2D, center: number, ring: boolean) {
  const half = (SPIN_MARK_WIDTH * TEXTURE_RADIUS) / 2;
  const length = SPIN_MARK_LENGTH * TEXTURE_RADIUS;
  context.save();
  context.beginPath();
  context.arc(center, center, TEXTURE_RADIUS, 0, Math.PI * 2);
  context.clip();
  context.beginPath();
  context.rect(center, center - half, length, half * 2);
  context.moveTo(center + half, center);
  context.arc(center, center, half, 0, Math.PI * 2);
  if (ring) {
    context.fillStyle = '#ffffff';
  } else {
    context.globalCompositeOperation = 'destination-out';
    context.fillStyle = `rgba(0, 0, 0, ${1 - SPIN_MARK_ALPHA})`;
  }
  context.fill('nonzero');
  context.restore();
}

