import { Application, Container, Graphics, Sprite, Texture, UPDATE_PRIORITY } from 'pixi.js';
import {
  AFTERGLOW_BAND_WIDTH,
  AFTERGLOW_STAMP_RADIUS,
  AfterglowBuffer,
  afterglowStampTextures,
} from './afterglow';
import { type BallSkin, type SkinPicture, ballSkinFor, destroyBallSkin } from './ballSkin';
import { SPIN_BLUR_SHUTTER, spinBlurIndex } from './spinBlur';
import { CrawlerLayer, type CrawlerLook, type PlainColours } from './crawlerLayer';
import { BallCrawlerLayer } from './ballCrawlerLayer';
import { FIXED_STEP_SECONDS } from '../sim/fixedStep';
import { RAY_TEXTURE_RADIUS, rayTexture, redrawRayTexture } from './fxTextures';
import {
  BALL_CURVE,
  BALL_TRAIL_MAX_RADII,
  BALL_TRAIL_SECONDS,
  AFTERGLOW_MAX_SECONDS,
  NO_MOTION_FX,
  afterglowLife,
  afterglowTint,
  SpeedHold,
  TrailHistory,
  hasSolidBody,
  rayAlpha,
  rayScale,
  rayShapeExponent,
  bodyAlpha,
  scaledAlpha,
  solidShare,
  SPIN_MARK_LENGTH,
  SPIN_MARK_WIDTH,
  bodyRotates,
  shapeRotation,
  showsSpinMark,
  sparkleScale,
  speedFactor,
  type MotionFx,
} from './motionFx';
import { FX_RANGES, SETTING_RANGES, USUAL_OPACITY } from '../sim/settings';
import { FishMotion, KOI_FISH, fishParts, type Polygon } from './fishBody';
import { BallKoi } from './ballKoi';
import type { KoiCoat } from '../sim/koi';
import type { WorldSnapshot } from '../sim/physicsWorld';
import type {
  BallPalette,
  BallSkinChoice,
  ParticleGlowMode,
  ParticlePalette,
  ParticleSkinChoice,
  ParticleSkinColor,
  RayDrawing,
} from '../sim/settings';
import { paletteColor, speedColorToward, vividGlowColor } from './particleColors';
import { SpriteParticleLayer } from './spriteParticleLayer';

// The ball's body outline in one frame, for the afterglow: a circle, or
// polygons (star, fish) in world coordinates, or nothing (`sparkle`).
// `discRadius` is the disc stamped there, inside the outline; `bandRadius`
// the half-width of the band stamped along a step.
type BallFootprint = {
  x: number;
  y: number;
  ballRadius: number;
  radius: number;
  discRadius: number;
  bandRadius: number;
  polygons: number[][] | null;
  outline: boolean;
};

type BallStyle = {
  glow: number;
  glowAlpha: number;
  fill: number;
  fillAlpha: number;
  highlight: number;
  highlightAlpha: number;
  shade: number;
  shadeAlpha: number;
  stroke: number;
  strokeAlpha: number;
  center: number;
  centerAlpha: number;
  // The colour a skin in `Palette colors` is tinted by, when not `fill`:
  // a black tint would leave no pattern at all.
  skinTint?: number;
};

// A dot's and No.1's alpha at the usual `Opacity`.
const PARTICLE_RIM_ALPHA = USUAL_OPACITY.particle;
const LEADER_COLOR = 0xf7fbff;
const LEADER_RIM_ALPHA = 0.94;
const LEADER_HALO_ALPHA = 0.18;
const LEADER_HALO_SCALE = 1.75;
const BALL_STAR_INNER_RATIO = 0.5;
// The grip ring round a held Ball (`Spin & Flick`, `Twist`): a faint
// circle with marks that turn with the Ball, brighter while a second finger
// turns it; it fades in and out over about `GRIP_RING_FADE_SECONDS`.
const GRIP_RING_ALPHA = 0.32;
const GRIP_RING_IDLE = 0.55;
const GRIP_RING_MARKS = 12;
const GRIP_RING_MARK_LENGTH = 7;
const GRIP_RING_FADE_SECONDS = 0.12;

// Ball trail segments: width and opacity taper toward the oldest point.
// Per segment; about five resampled segments overlap near the head.
const BALL_TRAIL_ALPHA = 0.24;
// Path history kept for the longest Trail `Length`.
const BALL_TRAIL_HISTORY_SECONDS = BALL_TRAIL_SECONDS * FX_RANGES.trailLength[1];
// Ball `Sparkle` alpha at the usual `Opacity`.
const BALL_SPARKLE_ALPHA = 0.72;
// How much stronger than usual the flat Ball's glow, highlight and shade get
// at `Opacity` 100%.
const BALL_LIGHTING_GAIN = 0.5;
const BALL_TRAIL_SPACING_RADII = 0.4;
const BALL_TRAIL_MIN_WIDTH = 0.15;
// Afterglow: screen pixels added to each cut-out's radius. Negative: the
// cut-out sits just inside the body's edge, so the glow reaches under the
// body's antialiased edge and no dark seam separates them. (A cut-out
// larger than the body showed as a thin black ring.) A resting dot stamps
// no glow, so there is nothing to hide at its edge.
const AFTERGLOW_ERASE_GROW_PX = -0.5;
// A ball that moved further than this many radii in one frame was placed,
// not moving, and leaves no glow.
const BALL_AFTERGLOW_MAX_STEP_RADII = 12;
const BALL_GLOW_SPEED_SECONDS = 0.2;
// Band pieces about this many band half-widths long, at most this many.
const BALL_AFTERGLOW_PIECE_RADII = 0.25;
const BALL_AFTERGLOW_MAX_PIECES = 16;
// Half-width of a five-point star across any direction, against its outer
// radius (about sin 72 degrees); the band along a star's step is this wide.
const STAR_SPAN = Math.sin((2 * Math.PI) / 5);

export class PixiRenderer {
  private readonly app = new Application();
  private readonly control = new Graphics();
  private gripRingFade = 0;
  private gripRingRadius = 0;
  private gripRingAt = -1;
  private readonly table = new Graphics();
  private readonly ballTrail = new Graphics();
  private readonly ballTrailHistory = new TrailHistory(BALL_TRAIL_HISTORY_SECONDS * 1000);
  private readonly ballSpeedHold = new SpeedHold();
  // Ball fish beat and turn curl; the ball draws its bent outline live.
  private readonly ballFish = new FishMotion();
  private ballFishAt = -1;
  // The Ball's fish in a koi coat, as a bent picture in place of the
  // outlines; under `control`, so the grip ring stays on top.
  private readonly ballKoi = new BallKoi();
  private ballRays: Sprite | null = null;
  private ballSparkle: Sprite | null = null;
  // The round Ball's skin (a marble): the pattern turns with the Ball, the
  // light over it does not. Under `control`, so the grip ring stays on top.
  private ballSkin: BallSkin | null = null;
  private particleSkin: ParticleSkinChoice = 'off';
  private fishKoi: string | null = null;
  private particleTurnTime = 0;
  private particleSkinColor: ParticleSkinColor = 'tint';
  private particleSkinGloss = true;
  private particleSkinSeed: number | null = null;
  // The skin made last, as `<choice>:<color>:<gloss>`.
  private ballSkinKey = 'off';
  private ballSkinSpinBlur = true;
  // The blurred copy on screen (-1: the sharp pattern), for the overlay.
  private ballSkinBlurIndex = -1;
  private readonly ballSkinView = new Container();
  private readonly ballSkinGround = new Sprite();
  private readonly ballSkinPattern = new Sprite();
  private readonly ballSkinMilk = new Sprite();
  private readonly ballSkinLight = new Sprite();
  // One afterglow buffer per card, so each card's Strength and Length (the
  // buffer's opacity and time stretch) are its own. A buffer allocates its
  // screen-sized textures only when first used.
  private afterglow: AfterglowBuffer | null = null;
  private ballAfterglow: AfterglowBuffer | null = null;
  // The ball's outline is also cut out of the particles' glow, so the dots'
  // glow does not show through the translucent ball.
  private readonly ballFootprintOverDots = new Graphics();
  // Ball afterglow: a disc at last frame's position and a band to here are
  // stamped, and the outline here is cut out.
  private readonly ballStamps = new Container();
  private readonly ballDisc = new Sprite(afterglowStampTextures().disc);
  // The band is split into pieces whose age runs from last frame's to this
  // frame's, so neighbouring frames' glow dies evenly: the ball steps far
  // per frame, and one age per band left sawtooth edges on curves.
  private readonly ballBands: Sprite[] = [];
  private readonly ballFootprint = new Graphics();
  private lastBallFootprint: BallFootprint | null = null;
  // The ball's speed for its glow's life, smoothed: the held speed still
  // steps between frames with and without a pointer event, and neighbouring
  // stamps with different lives would die at different times (dark slats).
  private ballGlowSpeed = 0;
  private ballGlowAt = -1;
  private particleFx: MotionFx = NO_MOTION_FX;
  // `Shape` `Crawler`: its look, or null for every other shape.
  private crawlerLook: CrawlerLook | null = null;
  private readonly crawlerLayer = new CrawlerLayer();
  // The Ball's `Shape` `Crawler`: its look, or null for every other shape.
  private ballCrawlerLook: CrawlerLook | null = null;
  private readonly ballCrawler = new BallCrawlerLayer();
  private ballFx: MotionFx = NO_MOTION_FX;
  private spriteParticles: SpriteParticleLayer | null = null;
  private tableWidth = -1;
  private tableHeight = -1;
  private particleBaseColors: number[] = [];
  // Glow target per dot for the sprite path; empty when stale.
  private particleGlowTargets: number[] = [];
  private particlePalette: ParticlePalette = 'blue';
  private particleRimWidthPercent = 20;
  private particleBrightnessResponse = 1;
  private particleGlowMode: ParticleGlowMode = 'gold';
  private particleGlowVividness = 0.85;
  private particleLeaderVisible = false;
  private ballPalette: BallPalette = 'blue';
  private ballRimEnabled = true;
  private renderStartedAt = 0;
  private renderTimeListener: ((ms: number) => void) | null = null;

  constructor(
    private readonly root: HTMLElement,
    readonly rayDrawing: RayDrawing = 'mesh',
    readonly antialias = false,
  ) {}

  get rendererName() {
    return this.app.renderer.name;
  }

  get resolution() {
    return this.app.renderer.resolution;
  }

  // Pixi renders from its own ticker at LOW priority; these bracket that call.
  setRenderTimeListener(listener: ((ms: number) => void) | null) {
    const ticker = this.app.ticker;
    ticker.remove(this.markRenderStart);
    ticker.remove(this.markRenderEnd);
    this.renderTimeListener = listener;
    if (listener) {
      ticker.add(this.markRenderStart, undefined, UPDATE_PRIORITY.LOW + 1);
      ticker.add(this.markRenderEnd, undefined, UPDATE_PRIORITY.UTILITY);
    }
  }

  private readonly markRenderStart = () => {
    this.renderStartedAt = performance.now();
  };

  private readonly markRenderEnd = () => {
    this.renderTimeListener?.(performance.now() - this.renderStartedAt);
  };

  get canvas() {
    return this.app.canvas;
  }

  get width() {
    return this.app.renderer.width;
  }

  get height() {
    return this.app.renderer.height;
  }

  async init() {
    await this.app.init({
      resizeTo: window,
      background: '#05070b',
      antialias: this.antialias,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      powerPreference: 'high-performance',
    });

    this.app.canvas.className = 'stage';
    this.root.appendChild(this.app.canvas);
    this.ballRays = new Sprite(rayTexture(rayShapeExponent(this.ballFx.raysCurve)));
    this.ballRays.anchor.set(0.5);
    this.ballRays.blendMode = 'add';
    this.ballRays.visible = false;
    this.ballSparkle = new Sprite(rayTexture(rayShapeExponent(this.ballFx.shapeCurve)));
    this.ballSparkle.anchor.set(0.5);
    this.ballSparkle.blendMode = 'add';
    this.ballSparkle.visible = false;
    this.ballSkinGround.anchor.set(0.5);
    this.ballSkinPattern.anchor.set(0.5);
    this.ballSkinMilk.anchor.set(0.5);
    this.ballSkinLight.anchor.set(0.5);
    this.ballSkinView.addChild(this.ballSkinGround, this.ballSkinPattern, this.ballSkinMilk, this.ballSkinLight);
    this.ballSkinView.visible = false;
    this.afterglow = new AfterglowBuffer(this.app.renderer);
    this.ballAfterglow = new AfterglowBuffer(this.app.renderer);
    this.ballDisc.anchor.set(0.5);
    this.ballStamps.addChild(this.ballDisc);
    this.ballAfterglow.stamps.addChild(this.ballStamps);
    this.ballAfterglow.erasers.addChild(this.ballFootprint);
    this.afterglow.erasers.addChild(this.ballFootprintOverDots);
    this.spriteParticles = new SpriteParticleLayer(this.particleRimWidthPercent, this.rayDrawing);
    this.spriteParticles.fixSkinSeed(this.particleSkinSeed);
    this.spriteParticles.setSkin(this.particleSkin === 'off' ? null : this.particleSkin, this.particleSkinColor, this.particleSkinGloss);
    this.spriteParticles.setFishKoi(this.fishKoi);
    this.spriteParticles.turnTime = this.particleTurnTime;
    this.afterglow.prestamps.addChild(this.spriteParticles.prestamps);
    this.afterglow.stamps.addChild(this.spriteParticles.stamps);
    this.afterglow.erasers.addChild(this.spriteParticles.erasers);
    this.app.stage.addChild(
      this.table,
      this.ballAfterglow.view,
      this.afterglow.view,
      this.spriteParticles.view,
      this.crawlerLayer.view,
      this.ballTrail,
      this.ballSkinView,
      this.ballKoi.view,
      this.ballCrawler.view,
      this.control,
      this.ballSparkle,
      this.ballRays,
    );
    this.setParticleFx(this.particleFx);
    this.setBallFx(this.ballFx);
  }

  render(snapshot: WorldSnapshot) {
    // Crawlers replace the dots' own drawing and effects while they act.
    const crawlers = this.crawlerLook && snapshot.crawlers ? snapshot.crawlers : null;
    const afterglows = this.beginAfterglow(crawlers === null);
    // The table is redrawn only when its size changes.
    if (snapshot.width !== this.tableWidth || snapshot.height !== this.tableHeight) {
      this.tableWidth = snapshot.width;
      this.tableHeight = snapshot.height;
      this.drawTable(snapshot.width, snapshot.height);
    }
    if (crawlers && this.crawlerLook) {
      if (this.spriteParticles) this.spriteParticles.view.visible = false;
      this.crawlerLayer.draw(
        crawlers,
        snapshot.width,
        snapshot.height,
        this.app.stage.scale.x * this.app.renderer.resolution,
        this.crawlerLook,
        this.particleFx.opacity,
        this.plainCrawlerColours(snapshot),
      );
    } else {
      this.crawlerLayer.hide();
      if (this.spriteParticles) {
        this.spriteParticles.view.visible = true;
        this.drawSpriteParticles(this.spriteParticles, snapshot);
      }
    }
    this.drawControl(snapshot);
    for (const afterglow of afterglows) {
      afterglow.finish();
    }
  }

  // Afterglow buffer state for the debug overlay: off, or the format and
  // which cards' buffers run.
  // Dot Rays drawing and its fill in device pixels this frame, or null while
  // dot Rays are off.
  get rayFillState() {
    const fill = this.spriteParticles?.rayFill;
    return fill ? { drawing: this.rayDrawing, ...fill } : null;
  }

  get afterglowState() {
    const on = [
      this.afterglow?.view.visible ? 'dots' : '',
      this.ballAfterglow?.view.visible ? 'ball' : '',
    ].filter(Boolean);
    const format = this.afterglow?.format ?? this.ballAfterglow?.format;
    return on.length > 0 && format ? `${format} (${on.join('+')})` : 'off';
  }

  // Before the bodies are updated: sizes the buffers in use and draws the
  // stamps that can only show last frame's pose. The rest is drawn in
  // finish().
  private beginAfterglow(dotsDrawn: boolean) {
    const running: AfterglowBuffer[] = [];
    const viewScale = this.app.stage.scale.x;
    const particles = this.particleFx.afterglow && this.spriteParticles !== null && dotsDrawn;
    const start = (buffer: AfterglowBuffer | null, on: boolean) => {
      if (!buffer) {
        return;
      }
      if (on) {
        buffer.begin(viewScale);
        running.push(buffer);
      } else if (buffer.view.visible) {
        buffer.stop();
      }
    };
    if (particles) {
      this.spriteParticles?.setAfterglow(true, AFTERGLOW_ERASE_GROW_PX / viewScale);
    }
    start(this.afterglow, particles);
    start(this.ballAfterglow, this.ballFx.afterglow);
    return running;
  }

  resize() {
    this.app.renderer.resize(window.innerWidth, window.innerHeight);
  }

  dispose() {
    this.afterglow?.destroy();
    this.ballAfterglow?.destroy();
    this.spriteParticles?.destroy();
    this.crawlerLayer.destroy();
    this.ballCrawler.destroy();
    this.ballKoi.destroy();
    this.ballRays?.texture.destroy(true);
    this.ballSparkle?.texture.destroy(true);
    this.app.destroy(true);
  }

  // View Scale: snapshots are in world units; the stage maps them to screen px.
  setViewScale(scale: number) {
    this.app.stage.scale.set(scale);
  }

  setParticlePalette(palette: ParticlePalette) {
    if (this.particlePalette === palette) {
      return;
    }

    this.particlePalette = palette;
    this.particleBaseColors = [];
  }

  setParticleRimWidth(width: number) {
    const [min, max] = SETTING_RANGES.particleRimWidth;
    this.particleRimWidthPercent = Math.max(min, Math.min(width, max));
    this.spriteParticles?.setRimWidth(this.particleRimWidthPercent);
  }

  setParticleBrightnessResponse(response: number) {
    this.particleBrightnessResponse = Math.max(0, Math.min(response, 100));
  }

  setParticleGlowMode(mode: ParticleGlowMode) {
    this.particleGlowMode = mode;
    this.particleGlowTargets = [];
  }

  setParticleGlowVividness(vividness: number) {
    const [min, max] = SETTING_RANGES.particleGlowVividness;
    this.particleGlowVividness = Math.max(min, Math.min(vividness, max));
    this.particleGlowTargets = [];
  }

  setParticleLeaderVisible(visible: boolean) {
    this.particleLeaderVisible = visible;
  }

  setBallPalette(palette: BallPalette) {
    this.ballPalette = palette;
  }

  setBallRimEnabled(enabled: boolean) {
    this.ballRimEnabled = enabled;
  }

  // The Ball fish's koi coat, or null for the plain fish (spec `Proposed:
  // Koi for the Ball's Fish`).
  setBallKoi(coat: KoiCoat | null) {
    this.ballKoi.setCoat(coat);
  }

  // For the debug overlay, while the Ball is a koi.
  get ballFishLabel() {
    return this.ballFx.shape === 'fish' ? this.ballKoi.label : null;
  }

  // The round Ball's skin from the settings: `off`, or a marble, the strobe
  // disc or a simple design, in its colour way and with or without gloss;
  // made once here and kept until one of the three changes.
  setBallSkinChoice(choice: BallSkinChoice, color: ParticleSkinColor = 'own', gloss = true) {
    const key = choice === 'off' ? 'off' : `${choice}:${color}:${gloss ? 'gloss' : 'matt'}`;
    if (key === this.ballSkinKey) {
      return;
    }
    this.ballSkinKey = key;
    this.setBallSkin(choice === 'off' ? null : ballSkinFor(choice, color, gloss));
  }

  // `?spinblur=off` keeps the pattern sharp at any spin (for comparison).
  setBallSkinSpinBlur(enabled: boolean) {
    this.ballSkinSpinBlur = enabled;
  }

  // A skin from any source; the renderer owns it from here and destroys it
  // when it is replaced.
  setBallSkin(skin: BallSkin | null) {
    if (this.ballSkin) {
      destroyBallSkin(this.ballSkin);
    }
    this.ballSkin = skin;
    // Never left holding a destroyed texture.
    this.ballSkinGround.texture = skin?.ground?.texture ?? Texture.EMPTY;
    this.ballSkinPattern.texture = skin?.pattern.texture ?? Texture.EMPTY;
    this.ballSkinMilk.texture = skin?.milk?.texture ?? Texture.EMPTY;
    this.ballSkinLight.texture = skin?.light?.texture ?? Texture.EMPTY;
  }

  // For the debug overlay: `marble:swirl`, or null without a skin.
  // With the blur on screen: `marble:swirl spin_blur=0.13` (the arc in
  // radians of the copy shown, 0 for the sharp one) or `spin_blur=off`.
  get ballSkinLabel() {
    const skin = this.ballSkin;
    if (!skin) {
      return null;
    }
    if (skin.spinBlur.length === 0) {
      return skin.label;
    }
    const arc = this.ballSkinBlurIndex < 0 ? 0 : skin.spinBlur[this.ballSkinBlurIndex].arc;
    return `${skin.label} spin_blur=${this.ballSkinSpinBlur ? arc.toFixed(3) : 'off'}`;
  }

  // The dots' skin (`Skin` on the Particles card, `?pskin=`).
  setParticleSkin(choice: ParticleSkinChoice, color: ParticleSkinColor, gloss: boolean) {
    this.particleSkin = choice;
    this.particleSkinColor = color;
    this.particleSkinGloss = gloss;
    this.spriteParticles?.setSkin(choice === 'off' ? null : choice, color, gloss);
  }

  // The fish dots' koi coats (`sim/koi.ts`), or null for the plain fish.
  setFishKoi(koi: string | null) {
    this.fishKoi = koi;
    this.spriteParticles?.setFishKoi(koi);
  }

  // The dots' `Turn time`, in seconds (`facing.ts`).
  setParticleTurnTime(seconds: number) {
    this.particleTurnTime = seconds;
    if (this.spriteParticles) {
      this.spriteParticles.turnTime = seconds;
    }
  }

  get fishSkinLabel() {
    return this.spriteParticles?.fishSkinLabel ?? null;
  }

  // A new draw of which dot shows which stone, for a recipe skin (a preset
  // opened, spec `Proposed: recipe skins on the dots`).
  drawParticleSkinAnew() {
    this.spriteParticles?.drawSkinAnew();
  }

  // The dots' `Glass`, the density of a marble's glass alone.
  setParticleGlass(density: number) {
    this.spriteParticles?.setSkinGlass(density);
  }

  // `?pseed=`: one fixed draw, for checks and screenshots (null: random).
  fixParticleSkinSeed(seed: number | null) {
    this.particleSkinSeed = seed;
    this.spriteParticles?.fixSkinSeed(seed);
  }

  // For the debug overlay: `swirl:tint texels=90` (with ` gloss=off`), or
  // null while off.
  get particleSkinLabel() {
    return this.spriteParticles?.skinLabel ?? null;
  }

  // `Shape` `Crawler`'s look, or null while the dots have another shape.
  setCrawlerLook(look: CrawlerLook | null) {
    this.crawlerLook = look;
  }

  // The Ball's `Shape` `Crawler` look, or null while the Ball has another
  // shape.
  setBallCrawlerLook(look: CrawlerLook | null) {
    this.ballCrawlerLook = look;
  }

  // For the debug overlay: the Ball crawler's canvas (`640x384`), or null.
  get ballCrawlerCanvas() {
    return this.ballCrawler.canvasSize;
  }

  // For the debug overlay: whether crawlers are drawn this frame.
  get crawlersDrawn() {
    return this.crawlerLayer.view.visible;
  }

  // The dots' shape and motion effects.
  setParticleFx(fx: MotionFx) {
    this.particleFx = fx;
    if (!fx.afterglow) {
      this.spriteParticles?.setAfterglow(false);
    }
    this.afterglow?.setTuning(fx.afterglowStrength, fx.afterglowLength);
    this.spriteParticles?.setTuning({
      opacity: fx.opacity,
      shapeCurve: fx.shapeCurve,
      trailOpacity: fx.trailOpacity,
      trailLength: fx.trailLength,
    });
    this.spriteParticles?.setEffects(fx.rays, fx.trail, fx.raysTurn, fx.raysCurve);
    this.spriteParticles?.setShape(fx.shape, fx.shapeTurn);
  }

  setBallFx(fx: MotionFx) {
    this.ballAfterglow?.setTuning(fx.afterglowStrength, fx.afterglowLength);
    if (this.ballSparkle && fx.shapeCurve !== this.ballFx.shapeCurve) {
      redrawRayTexture(this.ballSparkle.texture, rayShapeExponent(fx.shapeCurve));
    }
    // The held heading and speed also turn the shape, set the fish beat and
    // the afterglow's life, so the hold runs while any of them needs it.
    if (!fx.rays && fx.shape !== 'fish' && !(fx.shapeTurn === 'motion' && bodyRotates(fx.shape, fx.shapeTurn)) && !fx.afterglow) {
      this.ballSpeedHold.reset();
    }
    if (!fx.trail) {
      this.ballTrailHistory.clear();
      this.ballTrail.clear();
    }
    if (!fx.afterglow) {
      this.setBallAfterglow(null, 0, 0);
    }
    if (this.ballRays && fx.raysCurve !== this.ballFx.raysCurve) {
      redrawRayTexture(this.ballRays.texture, rayShapeExponent(fx.raysCurve));
    }
    this.ballFx = fx;
  }

  private drawTable(width: number, height: number) {
    this.table.clear();
    this.table.rect(0, 0, width, height).fill(0x05070b);
    this.table.rect(1, 1, width - 2, height - 2).stroke({
      color: 0x233044,
      width: 2,
      alpha: 0.75,
    });
  }

  // Dot colours and alphas, written into sprites.
  private drawSpriteParticles(layer: SpriteParticleLayer, snapshot: WorldSnapshot) {
    const particles = snapshot.particles;
    const count = particles.length;
    this.ensureParticleColors(count);
    const brightness = this.particleBrightnessResponse;
    const glowTargets = brightness > 0 ? this.ensureParticleGlowTargets(count) : null;
    const leaderVisible = this.particleLeaderVisible && count > 0;
    layer.setPixelScale(this.app.stage.scale.x * this.app.renderer.resolution);
    layer.setSkinRadius(snapshot.particleRadiusMax);
    layer.setCount(count);

    for (let index = 0; index < count; index += 1) {
      const dot = particles[index];
      // A resting dot (`Physical collision` entry) is not drawn.
      if (!dot.visible) {
        layer.hideParticle(index);
        continue;
      }
      const baseColor = this.particleBaseColors[index];
      let color = glowTargets
        ? speedColorToward(dot.speed, baseColor, brightness, glowTargets[index])
        : baseColor;
      let alpha: number = PARTICLE_RIM_ALPHA;
      if (leaderVisible && index === 0) {
        color = LEADER_COLOR;
        alpha = LEADER_RIM_ALPHA;
      }
      layer.setParticle(index, dot.x, dot.y, dot.radius, color, alpha, dot.vx, dot.vy, dot.speed, dot.angle, dot.facing);
    }
    layer.finishFrame();

    if (leaderVisible && particles[0].visible) {
      const leader = particles[0];
      layer.setHalo(
        true,
        leader.x,
        leader.y,
        leader.radius * LEADER_HALO_SCALE,
        LEADER_COLOR,
        LEADER_HALO_ALPHA,
      );
    } else {
      layer.setHalo(false);
    }
  }

  private drawControl(snapshot: WorldSnapshot) {
    const ball = snapshot.controlBall;
    this.control.clear();
    if (this.ballRays) {
      this.ballRays.visible = false;
    }
    if (this.ballSparkle) {
      this.ballSparkle.visible = false;
    }
    this.ballSkinView.visible = false;
    this.ballKoi.hide();
    this.ballCrawler.hide();
    if (!ball.visible) {
      this.ballTrailHistory.clear();
      this.ballTrail.clear();
      this.setBallAfterglow(null, 0, 0);
      this.gripRingFade = 0;
      return;
    }

    if (this.drawBallCrawler(snapshot)) {
      return;
    }

    const style = withOpacity(ballStyle(this.ballPalette), this.ballFx.opacity);
    if (this.ballFx.trail) {
      this.drawBallTrail(ball, style.fill);
    }

    const shape = this.ballFx.shape;
    const solid = hasSolidBody(shape);
    const turn = this.ballFx.shapeTurn;
    const turning = bodyRotates(shape, turn);
    const spin = turn === 'spin';
    // One held heading per frame, shared by the shape and the rays.
    const now = performance.now();
    // The afterglow uses the held speed: a frame without a pointer event
    // would otherwise stamp the long life of a still ball.
    const strokes = this.ballFx.afterglow && !solid;
    const motion = this.ballFx.rays || (turning && !spin) || shape === 'fish' || this.ballFx.afterglow
      ? this.ballSpeedHold.update(ball.speed, ball.vx, ball.vy, now)
      : null;
    const rotation = shapeRotation(shape, turn, motion?.heading ?? 0, ball.angle);
    // The afterglow follows the body outline, not the darker glow around it.
    // Without a solid body (Sparkle), it is a stroke whose width follows
    // speed.
    const strokeRadius = ball.radius * (strokes ? speedFactor(motion?.speed ?? 0, BALL_CURVE) : 1);
    const footprint: BallFootprint = {
      x: ball.x,
      y: ball.y,
      ballRadius: ball.radius,
      radius: strokeRadius,
      discRadius: strokeRadius,
      bandRadius: strokeRadius,
      polygons: null,
      outline: solid,
    };
    if (shape === 'star') {
      const outer = ball.radius * 1.3;
      const inner = outer * BALL_STAR_INNER_RATIO;
      footprint.polygons = [starPoints(ball.x, ball.y, outer, inner, rotation)];
      footprint.discRadius = inner;
      footprint.bandRadius = outer * STAR_SPAN;
      this.control
        .star(ball.x, ball.y, 5, outer * 1.04, inner * 1.04, rotation)
        .fill({ color: style.glow, alpha: style.glowAlpha });
      this.control
        .star(ball.x, ball.y, 5, outer, inner, rotation)
        .fill({ color: style.fill, alpha: style.fillAlpha });
      if (this.ballRimEnabled) {
        this.control.star(ball.x, ball.y, 5, outer, inner, rotation).stroke({
          color: style.stroke,
          width: 2,
          alpha: style.strokeAlpha,
        });
      }
    } else if (shape === 'fish') {
      const seconds = this.ballFishAt < 0 ? 0 : Math.min(Math.max(now - this.ballFishAt, 0) / 1000, 0.1);
      this.ballFishAt = now;
      const pose = this.ballFish.update(
        speedFactor(motion?.speed ?? 0, BALL_CURVE),
        turning ? (spin ? rotation : (motion?.heading ?? 0)) : null,
        seconds,
      );
      const koi = this.ballKoi.active;
      const parts = fishParts(pose, koi ? KOI_FISH : undefined);
      footprint.polygons = parts.map((part) => fishPoints(part, ball.x, ball.y, ball.radius, rotation));
      if (koi) {
        // A koi keeps its own colours: no glow, fill or rim; `Opacity` as a
        // skin's.
        this.ballKoi.draw(
          ball.x,
          ball.y,
          ball.radius,
          rotation,
          pose,
          bodyAlpha(1, this.ballFx.opacity, USUAL_OPACITY.ball),
          this.app.stage.scale.x * this.app.renderer.resolution,
          now,
        );
      }
      for (const part of koi ? [] : parts) {
        this.control
          .poly(fishPoints(part, ball.x, ball.y, ball.radius * 1.04, rotation))
          .fill({ color: style.glow, alpha: style.glowAlpha });
      }
      for (const part of koi ? [] : parts) {
        const outline = fishPoints(part, ball.x, ball.y, ball.radius, rotation);
        this.control.poly(outline).fill({ color: style.fill, alpha: style.fillAlpha });
        if (this.ballRimEnabled) {
          this.control.poly(outline).stroke({
            color: style.stroke,
            width: 2,
            alpha: style.strokeAlpha,
          });
        }
      }
    } else if (shape === 'circle' && this.ballSkin) {
      this.drawBallSkin(this.ballSkin, ball, style.skinTint ?? style.fill);
    } else if (shape === 'circle') {
      this.control
        .circle(ball.x, ball.y, ball.radius * 1.04)
        .fill({ color: style.glow, alpha: style.glowAlpha });
      this.control
        .circle(ball.x, ball.y, ball.radius)
        .fill({ color: style.fill, alpha: style.fillAlpha });
      this.control.circle(ball.x - ball.radius * 0.18, ball.y - ball.radius * 0.2, ball.radius * 0.56).fill({
        color: style.highlight,
        alpha: style.highlightAlpha,
      });
      this.control.circle(ball.x + ball.radius * 0.18, ball.y + ball.radius * 0.18, ball.radius * 0.72).fill({
        color: style.shade,
        alpha: style.shadeAlpha,
      });
      if (showsSpinMark(shape, turn)) {
        // The spoke turns with the Ball; the highlight and shade are
        // lighting and stay put.
        const width = ball.radius * SPIN_MARK_WIDTH;
        const reach = ball.radius * SPIN_MARK_LENGTH - width / 2;
        this.control
          .moveTo(ball.x, ball.y)
          .lineTo(ball.x + Math.cos(rotation) * reach, ball.y + Math.sin(rotation) * reach)
          .stroke({ color: style.center, width, alpha: style.centerAlpha, cap: 'round' });
      }
      if (this.ballRimEnabled) {
        this.control.circle(ball.x, ball.y, ball.radius).stroke({
          color: style.stroke,
          width: 2,
          alpha: style.strokeAlpha,
        });
      }
    } else if (shape === 'sparkle' && this.ballSparkle) {
      // The Rays X at a fixed size, in the palette's highlight colour.
      this.ballSparkle.visible = true;
      this.ballSparkle.position.set(ball.x, ball.y);
      this.ballSparkle.rotation = rotation;
      this.ballSparkle.scale.set(sparkleScale(ball.radius) / RAY_TEXTURE_RADIUS);
      this.ballSparkle.tint = style.highlight;
      this.ballSparkle.alpha = bodyAlpha(BALL_SPARKLE_ALPHA, this.ballFx.opacity, USUAL_OPACITY.ball);
    }
    if (!this.ballSkinView.visible && !this.ballKoi.view.visible) {
      this.control.circle(ball.x, ball.y, Math.max(ball.radius * 0.16, 4)).fill({
        color: style.center,
        alpha: style.centerAlpha,
      });
    }
    this.drawGripRing(ball, snapshot.gripRing, now);

    if (this.ballFx.afterglow) {
      const seconds = this.ballGlowAt < 0 ? 0 : Math.max(now - this.ballGlowAt, 0) / 1000;
      this.ballGlowAt = now;
      this.ballGlowSpeed += ((motion?.speed ?? 0) - this.ballGlowSpeed) * (1 - Math.exp(-seconds / BALL_GLOW_SPEED_SECONDS));
      this.setBallAfterglow(footprint, style.fill, this.ballGlowSpeed, seconds);
    }

    if (motion && this.ballFx.rays && this.ballRays) {
      const factor = speedFactor(motion.speed, BALL_CURVE);
      this.ballRays.visible = true;
      this.ballRays.position.set(ball.x, ball.y);
      this.ballRays.rotation = this.ballFx.raysTurn ? motion.heading : 0;
      this.ballRays.scale.set(rayScale(factor, ball.radius) / RAY_TEXTURE_RADIUS);
      // Additive: the light highlight color reads on every palette.
      this.ballRays.tint = style.highlight;
      this.ballRays.alpha = rayAlpha(factor);
    }
  }

  // The Ball's `Shape` `Crawler`: its body in place of the Ball's shape, with
  // the grip ring; the trail, afterglow and rays do not apply. False while
  // the Ball has another shape.
  private drawBallCrawler(snapshot: WorldSnapshot) {
    if (!this.ballCrawlerLook || !snapshot.ballCrawler) return false;
    const ball = snapshot.controlBall;
    this.ballTrailHistory.clear();
    this.ballTrail.clear();
    this.setBallAfterglow(null, 0, 0);
    this.ballCrawler.draw(
      snapshot.ballCrawler,
      snapshot.width,
      snapshot.height,
      this.app.stage.scale.x * this.app.renderer.resolution,
      this.ballCrawlerLook,
      bodyAlpha(1, this.ballFx.opacity, USUAL_OPACITY.ball),
      ballStyle(this.ballPalette).fill,
      ball.radius * 1.5 + 4,
    );
    this.drawGripRing(ball, snapshot.gripRing, performance.now());
    return true;
  }

  // The skin in place of the flat round Ball. The pattern always shows the
  // Ball's physical angle: it is a picture of the body itself, so the card's
  // `Turn` does not apply. The light stays put.
  // `tint`: the Ball's palette colour, for a skin drawn in greys.
  private drawBallSkin(skin: BallSkin, ball: WorldSnapshot['controlBall'], tint: number) {
    // A skin is solid from the usual `Opacity` up; below it, it fades.
    const alpha = bodyAlpha(1, this.ballFx.opacity, USUAL_OPACITY.ball);
    this.ballSkinView.visible = true;
    // The pattern blurred along the turn of one physics step: fast spin
    // blends its colours into rings.
    const arc = Math.abs(ball.spin ?? 0) * FIXED_STEP_SECONDS * SPIN_BLUR_SHUTTER;
    const index = this.ballSkinSpinBlur && skin.spinBlur.length > 0
      ? spinBlurIndex(arc, skin.spinBlur.map((level) => level.arc))
      : -1;
    this.ballSkinBlurIndex = index;
    const pattern = index < 0 ? skin.pattern : skin.spinBlur[index].picture;
    if (this.ballSkinPattern.texture !== pattern.texture) {
      this.ballSkinPattern.texture = pattern.texture;
    }
    placeSkinSprite(this.ballSkinPattern, pattern, ball, ball.angle, alpha);
    this.ballSkinPattern.tint = skin.tinted ? tint : 0xffffff;
    this.ballSkinMilk.visible = skin.milk !== null;
    if (skin.milk) {
      const milk = index < 0 || index >= skin.milkBlur.length ? skin.milk : skin.milkBlur[index];
      if (this.ballSkinMilk.texture !== milk.texture) {
        this.ballSkinMilk.texture = milk.texture;
      }
      placeSkinSprite(this.ballSkinMilk, milk, ball, ball.angle, alpha);
    }
    this.ballSkinGround.visible = skin.ground !== null;
    if (skin.ground) {
      placeSkinSprite(this.ballSkinGround, skin.ground, ball, 0, alpha);
    }
    this.ballSkinLight.visible = skin.light !== null;
    if (skin.light) {
      placeSkinSprite(this.ballSkinLight, skin.light, ball, 0, alpha);
    }
  }

  private drawGripRing(
    ball: WorldSnapshot['controlBall'],
    ring: WorldSnapshot['gripRing'],
    now: number,
  ) {
    const seconds = this.gripRingAt < 0 ? 0 : Math.min((now - this.gripRingAt) / 1000, 0.1);
    this.gripRingAt = now;
    if (ring) {
      this.gripRingRadius = ring.radius;
    }
    const target = ring ? (ring.turning ? 1 : GRIP_RING_IDLE) : 0;
    this.gripRingFade += (target - this.gripRingFade) * (1 - Math.exp(-seconds / GRIP_RING_FADE_SECONDS));
    if (this.gripRingFade < 0.01 || this.gripRingRadius <= 0) {
      return;
    }
    const radius = this.gripRingRadius;
    const alpha = GRIP_RING_ALPHA * this.gripRingFade;
    this.control.circle(ball.x, ball.y, radius).stroke({ color: 0xffffff, width: 1.5, alpha });
    const inner = radius - GRIP_RING_MARK_LENGTH;
    for (let index = 0; index < GRIP_RING_MARKS; index += 1) {
      const angle = ball.angle + (index * 2 * Math.PI) / GRIP_RING_MARKS;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      this.control
        .moveTo(ball.x + cos * inner, ball.y + sin * inner)
        .lineTo(ball.x + cos * radius, ball.y + sin * radius);
    }
    this.control.stroke({ color: 0xffffff, width: 2, alpha, cap: 'round' });
  }

  // Stamps a disc at last frame's position and a band from there to here,
  // and cuts out the outline here; null clears both. Opacity carries the
  // glow's life, from the speed. Without an outline (`none`) there is no
  // body to cut out: the disc is the stroke's round head here, and both are
  // as wide as the speed makes them, so a still ball leaves nothing.
  private setBallAfterglow(
    footprint: BallFootprint | null,
    color: number,
    speed: number,
    frameSeconds = 0,
  ) {
    const last = this.lastBallFootprint;
    this.lastBallFootprint = footprint;
    this.ballDisc.visible = false;
    for (const band of this.ballBands) {
      band.visible = false;
    }
    this.ballFootprint.clear();
    this.ballFootprintOverDots.clear();
    if (!footprint) {
      return;
    }
    // Stamp ages are in the buffer's stretched time (afterglow Length).
    frameSeconds /= this.ballFx.afterglowLength > 0 ? this.ballFx.afterglowLength : 1;
    const seconds = afterglowLife(speed, footprint.ballRadius);
    // Stamps a glow `age` seconds old already (see afterglowTint).
    const stamp = (sprite: Sprite, x: number, y: number, rotation: number, scale: number, age: number) =>
      placeStamp(
        sprite,
        x,
        y,
        rotation,
        scale,
        afterglowTint(color, seconds, age),
        Math.max(seconds - age, 0) / AFTERGLOW_MAX_SECONDS,
      );
    const dx = last ? footprint.x - last.x : 0;
    const dy = last ? footprint.y - last.y : 0;
    const step = Math.hypot(dx, dy);
    // A jump leaves nothing where the ball was.
    if (last && step <= footprint.ballRadius * BALL_AFTERGLOW_MAX_STEP_RADII) {
      const head = footprint.outline ? last : footprint;
      const headAge = footprint.outline ? frameSeconds : 0;
      stamp(this.ballDisc, head.x, head.y, 0, head.discRadius / AFTERGLOW_STAMP_RADIUS, headAge);
      const pieces = Math.min(
        Math.ceil(step / (BALL_AFTERGLOW_PIECE_RADII * footprint.bandRadius)),
        BALL_AFTERGLOW_MAX_PIECES,
      );
      const rotation = Math.atan2(dy, dx);
      for (let index = 0; index < pieces; index += 1) {
        const band = this.ballBand(index);
        const from = index / pieces;
        stamp(
          band,
          last.x + dx * from,
          last.y + dy * from,
          rotation,
          footprint.bandRadius / AFTERGLOW_STAMP_RADIUS,
          frameSeconds * (1 - (index + 1) / pieces),
        );
        band.scale.x = step / pieces / AFTERGLOW_BAND_WIDTH;
      }
    }
    if (!footprint.outline) {
      return;
    }
    const grow = AFTERGLOW_ERASE_GROW_PX / this.app.stage.scale.x;
    drawFootprint(this.ballFootprint, footprint, grow).fill({ color: 0xffffff, alpha: 1 });
    drawFootprint(this.ballFootprintOverDots, footprint, grow).fill({ color: 0xffffff, alpha: 1 });
  }

  private ballBand(index: number) {
    while (this.ballBands.length <= index) {
      const band = new Sprite(afterglowStampTextures().band);
      band.anchor.set(0, 0.5);
      band.visible = false;
      this.ballBands.push(band);
      this.ballStamps.addChildAt(band, 0);
    }
    return this.ballBands[index];
  }

  // Comet tail from the ball's recent path: round-capped segments that thin
  // and fade along the path, so the tail bends with the motion. The drawn
  // length is capped by path distance, and segments also fade with age, so
  // a ball that stops keeps a tail that dissolves gently instead of
  // vanishing. The path is resampled at a fixed spacing: translucent round
  // caps overlap, and with raw 16 ms samples a slow ball stacked dozens of
  // them into an opaque slab.
  private drawBallTrail(ball: { x: number; y: number; radius: number }, color: number) {
    const history = this.ballTrailHistory;
    const now = performance.now();
    history.push(ball.x, ball.y, now);
    this.ballTrail.clear();
    const count = history.length;
    // Trail `Length` stretches both the drawn path and how long it lasts.
    const lengthScale = this.ballFx.trailLength > 0 ? this.ballFx.trailLength : 1;
    const maxLength = ball.radius * BALL_TRAIL_MAX_RADII * lengthScale;
    const maxAgeMs = BALL_TRAIL_SECONDS * 1000 * lengthScale;
    const spacing = ball.radius * BALL_TRAIL_SPACING_RADII;
    let travelled = 0;
    let pending = 0;
    let from = history.at(0);

    for (let index = 1; index < count && travelled < maxLength; index += 1) {
      const to = history.at(index);
      // History is kept for the longest Length; older points are gone.
      if (now - to.time > maxAgeMs) {
        break;
      }
      const step = Math.hypot(to.x - history.at(index - 1).x, to.y - history.at(index - 1).y);
      travelled += step;
      pending += step;
      if (pending < spacing && index < count - 1) {
        continue;
      }
      if (pending === 0) {
        continue;
      }
      pending = 0;
      const segmentFrom = from;
      from = to;
      // Segments inside the ball would show through the star shape and the
      // translucent fill as a disc; the visible tail starts at the edge.
      // Without a solid body (Sparkle), the tail runs into the centre.
      if (hasSolidBody(this.ballFx.shape) && Math.hypot(to.x - ball.x, to.y - ball.y) < ball.radius) {
        continue;
      }
      const along = Math.min(travelled / maxLength, 1);
      const fresh = Math.max(1 - (now - to.time) / maxAgeMs, 0);
      const width = ball.radius * 2 * Math.max(1 - along, BALL_TRAIL_MIN_WIDTH);
      this.ballTrail.moveTo(segmentFrom.x, segmentFrom.y).lineTo(to.x, to.y).stroke({
        color,
        width,
        alpha: scaledAlpha(BALL_TRAIL_ALPHA * (1 - along) * Math.sqrt(fresh), this.ballFx.trailOpacity),
        cap: 'round',
      });
    }
  }

  // `Plain` crawlers: the colour a dot of the same id would have now.
  private plainCrawlerColours(snapshot: WorldSnapshot): PlainColours {
    const particles = snapshot.particles;
    this.ensureParticleColors(particles.length);
    const brightness = this.particleBrightnessResponse;
    const glowTargets = brightness > 0 ? this.ensureParticleGlowTargets(particles.length) : null;
    return {
      rim: this.particleRimWidthPercent,
      colourOf: (id) => {
        const base = this.particleBaseColors[id] ?? paletteColor(this.particlePalette, id);
        const dot = particles[id];
        return glowTargets && dot ? speedColorToward(dot.speed, base, brightness, glowTargets[id]) : base;
      },
    };
  }

  private ensureParticleColors(count: number) {
    if (this.particleBaseColors.length === count) {
      return;
    }

    this.particleBaseColors = Array.from({ length: count }, (_, index) =>
      paletteColor(this.particlePalette, index),
    );
  }

  private ensureParticleGlowTargets(count: number) {
    if (this.particleGlowTargets.length !== count) {
      this.particleGlowTargets = Array.from({ length: count }, (_, index) =>
        vividGlowColor(this.particleGlowMode, index, this.particleGlowVividness),
      );
    }
    return this.particleGlowTargets;
  }
}

function ballStyle(palette: BallPalette): BallStyle {
  switch (palette) {
    case 'black':
      return {
        glow: 0x11182a,
        glowAlpha: 0.48,
        fill: 0x02040a,
        fillAlpha: 0.78,
        highlight: 0x586586,
        highlightAlpha: 0.13,
        shade: 0x000000,
        shadeAlpha: 0.34,
        stroke: 0x8ea0c8,
        strokeAlpha: 0.72,
        center: 0x05070d,
        centerAlpha: 0.92,
        // Dark smoky glass: the slate of its highlight.
        skinTint: 0x586586,
      };
    case 'green':
      return {
        glow: 0x173d25,
        glowAlpha: 0.3,
        fill: 0x55c77a,
        fillAlpha: 0.4,
        highlight: 0xc5ffd6,
        highlightAlpha: 0.21,
        shade: 0x1e7a42,
        shadeAlpha: 0.16,
        stroke: 0x79e89a,
        strokeAlpha: 0.88,
        center: 0x3a9b58,
        centerAlpha: 0.72,
      };
    case 'yellow':
      return {
        glow: 0x5b4310,
        glowAlpha: 0.28,
        fill: 0xffc44d,
        fillAlpha: 0.42,
        highlight: 0xfff4b8,
        highlightAlpha: 0.23,
        shade: 0xb97618,
        shadeAlpha: 0.15,
        stroke: 0xffd36a,
        strokeAlpha: 0.9,
        center: 0xd49524,
        centerAlpha: 0.7,
      };
    case 'red':
      return {
        glow: 0x4d1114,
        glowAlpha: 0.3,
        fill: 0xd94a4a,
        fillAlpha: 0.42,
        highlight: 0xffb0a6,
        highlightAlpha: 0.2,
        shade: 0x7d1d25,
        shadeAlpha: 0.16,
        stroke: 0xff7a76,
        strokeAlpha: 0.88,
        center: 0x9b2b31,
        centerAlpha: 0.72,
      };
    case 'pink':
      return {
        glow: 0x552144,
        glowAlpha: 0.3,
        fill: 0xe774b7,
        fillAlpha: 0.4,
        highlight: 0xffd0ef,
        highlightAlpha: 0.22,
        shade: 0xa83372,
        shadeAlpha: 0.15,
        stroke: 0xff93cf,
        strokeAlpha: 0.88,
        center: 0xbd4b8f,
        centerAlpha: 0.72,
      };
    case 'orange':
      return {
        glow: 0x60300d,
        glowAlpha: 0.3,
        fill: 0xff8a33,
        fillAlpha: 0.41,
        highlight: 0xffd2a3,
        highlightAlpha: 0.22,
        shade: 0xaf4d16,
        shadeAlpha: 0.16,
        stroke: 0xffaa57,
        strokeAlpha: 0.9,
        center: 0xc76424,
        centerAlpha: 0.72,
      };
    case 'white':
      return {
        glow: 0x647184,
        glowAlpha: 0.26,
        fill: 0xf1f8ff,
        fillAlpha: 0.48,
        highlight: 0xffffff,
        highlightAlpha: 0.28,
        shade: 0x98adc0,
        shadeAlpha: 0.16,
        stroke: 0xc7d8e8,
        strokeAlpha: 0.95,
        center: 0xaebfce,
        centerAlpha: 0.72,
      };
    case 'blue':
    default:
      // Cobalt, about as dark as the blue dots: a lighter blue glares when
      // opaque (spec `A deeper blue for the Ball`).
      return {
        glow: 0x0a172e,
        glowAlpha: 0.24,
        fill: 0x2557b0,
        fillAlpha: 0.34,
        highlight: 0x9db3db,
        highlightAlpha: 0.18,
        shade: 0x143061,
        shadeAlpha: 0.12,
        stroke: 0x4670bc,
        strokeAlpha: 0.95,
        center: 0x193a76,
        centerAlpha: 0.78,
      };
  }
}

function placeSkinSprite(
  sprite: Sprite,
  picture: SkinPicture,
  ball: WorldSnapshot['controlBall'],
  rotation: number,
  alpha: number,
) {
  sprite.position.set(ball.x, ball.y);
  sprite.rotation = rotation;
  sprite.scale.set(ball.radius / picture.discRadius);
  sprite.alpha = alpha;
}

// Shape `Opacity`: the palette's own alphas at the usual opacity, the fill
// and centre opaque at 100% (`bodyAlpha`), while glow, highlight and shade
// stay lighting. The rim stroke keeps its alpha.
function withOpacity(style: BallStyle, opacity: number): BallStyle {
  const usual = USUAL_OPACITY.ball;
  const lighting = Math.min(opacity / usual, 1) + BALL_LIGHTING_GAIN * solidShare(opacity, usual);
  return {
    ...style,
    glowAlpha: scaledAlpha(style.glowAlpha, lighting),
    fillAlpha: bodyAlpha(style.fillAlpha, opacity, usual),
    highlightAlpha: scaledAlpha(style.highlightAlpha, lighting),
    shadeAlpha: scaledAlpha(style.shadeAlpha, lighting),
    centerAlpha: bodyAlpha(style.centerAlpha, opacity, usual),
  };
}

function placeStamp(
  sprite: Sprite,
  x: number,
  y: number,
  rotation: number,
  scale: number,
  color: number,
  alpha: number,
) {
  sprite.visible = true;
  sprite.position.set(x, y);
  sprite.rotation = rotation;
  sprite.scale.set(scale);
  sprite.tint = color;
  sprite.alpha = alpha;
}

// A footprint's outline as a path; `grow` changes a circle's radius
// (polygons are drawn as they are).
function drawFootprint(graphics: Graphics, footprint: BallFootprint, grow: number) {
  if (!footprint.polygons) {
    return graphics.circle(footprint.x, footprint.y, footprint.radius + grow);
  }
  for (const polygon of footprint.polygons) {
    graphics.poly(polygon);
  }
  return graphics;
}

// Same points as Graphics.star: the first point at `rotation` - 90 degrees.
function starPoints(x: number, y: number, outer: number, inner: number, rotation: number) {
  const points: number[] = [];
  for (let index = 0; index < 10; index += 1) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = rotation - Math.PI / 2 + (index * Math.PI) / 5;
    points.push(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
  }
  return points;
}

// One fish part in world coordinates, head centre at (x, y), nose turned to
// `rotation`.
function fishPoints(part: Polygon, x: number, y: number, radius: number, rotation: number) {
  const cos = Math.cos(rotation) * radius;
  const sin = Math.sin(rotation) * radius;
  const points: number[] = [];
  for (const [px, py] of part) {
    points.push(x + px * cos - py * sin, y + px * sin + py * cos);
  }
  return points;
}
