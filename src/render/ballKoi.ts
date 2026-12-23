// The Ball's `Fish` in a koi coat (spec `Proposed: Koi for the Ball's Fish`):
// one fish in its own `FishMesh`, painted at the Ball's size on screen so it
// stays sharp, and painted again when the size has settled.

import { Container } from 'pixi.js';
import type { KoiCoat } from '../sim/koi';
import { KOI_FISH, type FishPose } from './fishBody';
import { FishMesh, paintCoat } from './fishMesh';
import { koiPainter } from './koiPaint';
import { particleColor } from './particleColors';
import { BALL_KOI_BASE_TEXELS, ballKoiScale } from './ballKoiScale';

// A size held this long (ms) is painted; until then the old picture is
// stretched (a slider being dragged paints once, when it stops).
const SETTLE_MS = 300;
// The design the list shows: what is picked is what swims.
const SEED = 1;
// Paintings kept, newest last, so going back to a coat or size is instant.
const KEPT = 4;

export class BallKoi {
  readonly view = new Container();
  private coat: KoiCoat | null = null;
  private mesh: FishMesh | null = null;
  private scale = 0;
  private pending = 0;
  private pendingSince = 0;
  private paintMs = 0;
  private readonly painted = new Map<string, HTMLCanvasElement>();

  constructor() {
    this.view.visible = false;
  }

  get active() {
    return this.coat !== null;
  }

  // The coat, or null for the plain fish.
  setCoat(coat: KoiCoat | null) {
    if (coat === this.coat) {
      return;
    }
    this.coat = coat;
    this.dropMesh();
  }

  hide() {
    this.view.visible = false;
  }

  // `alpha` is the body's opacity; the coat keeps its own colours.
  draw(x: number, y: number, radius: number, rotation: number, pose: FishPose, alpha: number, pixelScale: number, now: number) {
    if (!this.coat) {
      return;
    }
    const wanted = ballKoiScale(radius, pixelScale);
    if (!this.mesh) {
      this.build(wanted);
    } else if (wanted !== this.scale) {
      if (wanted !== this.pending) {
        this.pending = wanted;
        this.pendingSince = now;
      } else if (now - this.pendingSince >= SETTLE_MS) {
        this.build(wanted);
      }
    } else {
      this.pending = 0;
    }
    const mesh = this.mesh!;
    mesh.setCount(1);
    mesh.setPosedFish(0, x, y, radius, rotation, particleColor(0xffffff, alpha), pose);
    mesh.finishFrame();
    this.view.visible = true;
  }

  // For the debug overlay: `koi:kohaku texels=104/r paint=90ms`.
  get label() {
    return this.coat === null
      ? null
      : `koi:${this.coat} texels=${Math.round(this.scale * BALL_KOI_BASE_TEXELS)}/r paint=${Math.round(this.paintMs)}ms`;
  }

  destroy() {
    this.dropMesh();
    this.painted.clear();
    this.view.destroy();
  }

  private build(scale: number) {
    const coat = this.coat!;
    const key = `${coat} ${scale}`;
    let picture = this.painted.get(key);
    if (!picture) {
      const started = performance.now();
      picture = paintCoat(koiPainter(coat, SEED, false, KOI_FISH), KOI_FISH, scale);
      this.paintMs = performance.now() - started;
    }
    this.painted.delete(key);
    this.painted.set(key, picture);
    while (this.painted.size > KEPT) {
      this.painted.delete(this.painted.keys().next().value!);
    }
    this.dropMesh();
    this.mesh = new FishMesh([picture], KOI_FISH, scale);
    this.mesh.draw(100);
    this.view.addChild(this.mesh.view);
    this.scale = scale;
    this.pending = 0;
  }

  private dropMesh() {
    if (this.mesh) {
      this.view.removeChild(this.mesh.view);
      this.mesh.destroy();
      this.mesh = null;
    }
    this.view.visible = false;
  }
}
