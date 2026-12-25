// The Ball's `Shape` `Crawler`: its one body, drawn with the dots' crawler
// drawing (`larvaPaint.ts`) on a canvas only as large as the body's bounds
// (clamped to the table), so the upload each frame stays small; the dots'
// bodies share one canvas the size of the table (`crawlerLayer.ts`).
// Spec: `Proposed: Crawler for the Ball's Shape`, rule 12.
//
// The body is drawn without the "lying on top" marks (no shadow, not
// larger): the Ball's other shapes have none, and a shadow scaled to a thin
// build's long body fell more than the Ball's radius away from it.

import { CanvasSource, Sprite, Texture } from 'pixi.js';
import type { CrawlersSnapshot } from '../sim/crawlers';
import type { CrawlerBuild } from '../sim/settings';
import type { CrawlerLook } from './crawlerLayer';
import { drawLarva, drawPlainCrawler, larvaTone, type LarvaForm } from './larvaPaint';

const FORMS: Record<CrawlerBuild, LarvaForm> = { stout: 'round', slender: 'slender', long: 'long', thin: 'thin', thread: 'thread' };
// Canvas sides grow in steps of this many device pixels, so a moving body
// does not make a new texture every frame.
const SIDE_STEP = 128;

// A fixed draw for the Ball's shade, so the body keeps it.
function fixedRandom() {
  let h = 0x2545f491;
  return () => {
    h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  };
}

export class BallCrawlerLayer {
  readonly view = new Sprite();
  private canvas: HTMLCanvasElement | null = null;
  private source: CanvasSource | null = null;
  private tone: [number, number, number] | null = null;
  private toneKey = '';

  constructor() {
    this.view.visible = false;
  }

  hide() {
    this.view.visible = false;
  }

  // For the debug overlay: the canvas in device pixels, or null while hidden.
  get canvasSize() {
    return this.view.visible && this.canvas ? `${this.canvas.width}x${this.canvas.height}` : null;
  }

  // `margin` (px): how far the drawing may reach past the joints (the
  // Ball's radius and a little). `colour`: the Ball's colour under `Plain`.
  draw(
    snapshot: CrawlersSnapshot,
    width: number,
    height: number,
    pixelScale: number,
    look: CrawlerLook,
    alpha: number,
    colour: number,
    margin: number,
  ) {
    const n = snapshot.jointsPerBody;
    const joints = snapshot.joints;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (let k = 0; k < n; k += 1) {
      left = Math.min(left, joints[k * 2]);
      right = Math.max(right, joints[k * 2]);
      top = Math.min(top, joints[k * 2 + 1]);
      bottom = Math.max(bottom, joints[k * 2 + 1]);
    }
    if (!Number.isFinite(left + right + top + bottom)) {
      this.hide();
      return;
    }
    left = Math.max(left - margin, -margin);
    top = Math.max(top - margin, -margin);
    right = Math.min(right + margin, width + margin);
    bottom = Math.min(bottom + margin, height + margin);
    const context = this.fit(Math.ceil((right - left) * pixelScale), Math.ceil((bottom - top) * pixelScale));
    const canvas = this.canvas!;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.setTransform(pixelScale, 0, 0, pixelScale, -left * pixelScale, -top * pixelScale);
    const form = FORMS[snapshot.build];
    const radius = snapshot.radius[0];
    if (look.skin === 'plain') {
      drawPlainCrawler(context, joints, 0, radius, {
        squirm: snapshot.squirm[0],
        lift: 0,
        shadow: false,
        grow: false,
        pixelRatio: pixelScale,
        colour,
        form,
        outline: 'capsule',
        squirmLook: look.squirm ? 'shade' : 'off',
        edge: false,
        rim: 100,
      });
    } else {
      const key = `${look.skin}:${look.pattern}`;
      if (!this.tone || key !== this.toneKey) {
        this.toneKey = key;
        this.tone = larvaTone(look.skin, look.pattern, fixedRandom());
      }
      drawLarva(context, joints, 0, radius, {
        squirm: snapshot.squirm[0],
        lift: 0,
        shadow: false,
        grow: false,
        pixelRatio: pixelScale,
        tone: this.tone,
        form,
        waves: look.squirm,
        skin: look.skin,
        pattern: look.pattern,
      });
    }
    this.source!.update();
    this.view.position.set(left, top);
    this.view.width = canvas.width / pixelScale;
    this.view.height = canvas.height / pixelScale;
    this.view.alpha = alpha;
    this.view.visible = true;
  }

  destroy() {
    this.view.texture.destroy(true);
    this.view.destroy();
  }

  // A canvas at least `w` x `h` device pixels, in steps of `SIDE_STEP`; a
  // new one (and texture) when it is too small or more than twice too large.
  private fit(w: number, h: number) {
    const needW = Math.max(SIDE_STEP, Math.ceil(w / SIDE_STEP) * SIDE_STEP);
    const needH = Math.max(SIDE_STEP, Math.ceil(h / SIDE_STEP) * SIDE_STEP);
    const canvas = this.canvas;
    const fits = canvas && canvas.width >= needW && canvas.height >= needH
      && canvas.width <= needW * 2 && canvas.height <= needH * 2;
    if (!fits) {
      const next = document.createElement('canvas');
      next.width = needW;
      next.height = needH;
      const old = this.view.texture;
      this.canvas = next;
      this.source = new CanvasSource({ resource: next, scaleMode: 'linear' });
      this.view.texture = new Texture({ source: this.source });
      if (old && old !== Texture.EMPTY) old.destroy(true);
    }
    const context = this.canvas!.getContext('2d');
    if (!context) throw new Error('2D canvas is not available for the Ball crawler');
    return context;
  }
}
