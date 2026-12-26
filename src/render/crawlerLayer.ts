// The dots' `Shape` `Crawler`: the long soft bodies, drawn with the trial
// page's 2D drawing (`larvaPaint.ts`) on a canvas that Pixi shows as one
// texture over the table, so the look is the same as on the trial page.
// Bodies are drawn from the bottom of the heap to the top; the one lying on
// another gets a shadow and is drawn slightly larger, both easing in and out.
// Spec: `Proposed: the soft creatures in the app`.

import { CanvasSource, Container, Sprite, Texture } from 'pixi.js';
import type { CrawlersSnapshot } from '../sim/crawlers';
import type { CrawlerBuild, CrawlerPattern, CrawlerSkin } from '../sim/settings';
import { drawLarva, drawPlainCrawler, getCrawlerDrawing, larvaTone, type LarvaForm, type LarvaLook } from './larvaPaint';
import { CrawlerMesh } from './crawlerMesh';

export type CrawlerLook = {
  skin: CrawlerSkin;
  pattern: CrawlerPattern;
  squirm: boolean;
};

// `Skin` `Plain`: each body's colour by its dot id (the dot's palette
// colour with `Glow` applied), and `Rim %`.
export type PlainColours = {
  colourOf: (id: number) => number;
  rim: number;
};

// Seconds over which the "on top" marks come and go, so they never pop.
const LIFT_EASE = 0.25;

const FORMS: Record<CrawlerBuild, LarvaForm> = { stout: 'round', slender: 'slender', long: 'long', thin: 'thin', thread: 'thread' };

// A fixed draw per dot id, so a body keeps its shade while it lives
// (exported for the dev page's `tones=1`).
export function idRandom(id: number, salt: number) {
  let h = (Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  return () => {
    h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  };
}

export class CrawlerLayer {
  readonly view = new Container();
  private readonly sprite = new Sprite();
  // Default `?crawldraw=gl`: the bodies on the GPU, made on first use.
  private mesh: CrawlerMesh | null = null;
  private meshLifts = new Float64Array(0);
  private meshColours = new Uint32Array(0);
  private meshTones: (readonly [number, number, number])[] = [];
  private canvas: HTMLCanvasElement | null = null;
  private source: CanvasSource | null = null;
  // Per dot id: how much the "on top" marks show (0 to 1).
  private lift: number[] = [];
  private tones = new Map<number, [number, number, number]>();
  private toneKey = '';
  private last = 0;

  constructor() {
    this.view.visible = false;
    this.view.addChild(this.sprite);
  }

  // Whether the GPU draws the bodies (default `?crawldraw=gl`, every skin),
  // and so the canvas the rest. `Plain` below `Rim %` 100 is drawn on the
  // GPU too, each ring's inside cut out as on the canvas (spec `Proposed:
  // the rings cut out on the GPU`; before it the canvas kept them,
  // decision C2).
  static drawsOnGpu() {
    return getCrawlerDrawing() === 'gl';
  }

  hide() {
    this.view.visible = false;
  }

  // `pixelScale`: device pixels per world unit (view scale times resolution).
  draw(
    snapshot: CrawlersSnapshot,
    width: number,
    height: number,
    pixelScale: number,
    look: CrawlerLook,
    opacity: number,
    plain: PlainColours,
  ) {
    const now = performance.now();
    const seconds = this.last > 0 ? Math.min((now - this.last) / 1000, 0.1) : 0;
    this.last = now;
    if (CrawlerLayer.drawsOnGpu()) {
      this.drawOnGpu(snapshot, pixelScale, look, opacity, seconds, plain);
      return;
    }
    if (this.mesh) this.mesh.view.visible = false;
    this.sprite.visible = true;
    const context = this.fit(width, height, pixelScale);
    const canvas = this.canvas!;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
    const key = `${look.skin}:${look.pattern}`;
    if (key !== this.toneKey) {
      this.toneKey = key;
      this.tones.clear();
    }
    const ease = seconds > 0 ? 1 - Math.exp(-seconds / LIFT_EASE) : 1;
    const form = FORMS[snapshot.build];
    for (let n = 0; n < snapshot.order.length; n += 1) {
      const i = snapshot.order[n];
      const id = snapshot.ids[i];
      const lift = (this.lift[id] ?? 0) + ((snapshot.onTop[i] ? 1 : 0) - (this.lift[id] ?? 0)) * ease;
      this.lift[id] = lift;
      if (look.skin === 'plain') {
        // The looks the user chose on the sample page (2026-12-23).
        drawPlainCrawler(context, snapshot.joints, i, snapshot.radius[i], {
          squirm: snapshot.squirm[i],
          lift,
          shadow: true,
          grow: true,
          pixelRatio: pixelScale,
          colour: plain.colourOf(id),
          form,
          outline: 'capsule',
          squirmLook: look.squirm ? 'shade' : 'off',
          edge: false,
          rim: plain.rim,
        });
        continue;
      }
      let tone = this.tones.get(id);
      if (!tone) {
        tone = larvaTone(look.skin, look.pattern, idRandom(id, 1));
        this.tones.set(id, tone);
      }
      const bodyLook: LarvaLook = {
        squirm: snapshot.squirm[i],
        lift,
        shadow: true,
        grow: true,
        pixelRatio: pixelScale,
        tone,
        form,
        waves: look.squirm,
        skin: look.skin,
        pattern: look.pattern,
      };
      drawLarva(context, snapshot.joints, i, snapshot.radius[i], bodyLook);
    }
    this.source!.update();
    this.sprite.width = width;
    this.sprite.height = height;
    this.sprite.alpha = opacity;
    this.view.visible = true;
  }

  destroy() {
    this.sprite.texture.destroy(true);
    this.mesh?.destroy();
    this.view.destroy({ children: true });
  }

  // The same lifts and tones (`Plain`: colours) as the canvas drawing,
  // handed to the mesh.
  private drawOnGpu(snapshot: CrawlersSnapshot, pixelScale: number, look: CrawlerLook, opacity: number, seconds: number, plain: PlainColours) {
    const skin = look.skin;
    const isPlain = skin === 'plain';
    if (!this.mesh) {
      this.mesh = new CrawlerMesh();
      this.view.addChild(this.mesh.view);
    }
    this.sprite.visible = false;
    const key = `${look.skin}:${look.pattern}`;
    if (key !== this.toneKey) {
      this.toneKey = key;
      this.tones.clear();
    }
    if (this.meshLifts.length < snapshot.count) this.meshLifts = new Float64Array(snapshot.count);
    if (isPlain && this.meshColours.length < snapshot.count) this.meshColours = new Uint32Array(snapshot.count);
    this.meshTones.length = snapshot.count;
    const ease = seconds > 0 ? 1 - Math.exp(-seconds / LIFT_EASE) : 1;
    for (let i = 0; i < snapshot.count; i += 1) {
      const id = snapshot.ids[i];
      const lift = (this.lift[id] ?? 0) + ((snapshot.onTop[i] ? 1 : 0) - (this.lift[id] ?? 0)) * ease;
      this.lift[id] = lift;
      this.meshLifts[i] = lift;
      if (skin === 'plain') {
        this.meshColours[i] = plain.colourOf(id);
        continue;
      }
      let tone = this.tones.get(id);
      if (!tone) {
        tone = larvaTone(skin, look.pattern, idRandom(id, 1));
        this.tones.set(id, tone);
      }
      this.meshTones[i] = tone;
    }
    this.mesh.draw(
      snapshot,
      FORMS[snapshot.build],
      skin,
      look.pattern,
      look.squirm,
      pixelScale,
      this.meshLifts,
      this.meshTones,
      opacity,
      isPlain ? { colours: this.meshColours, rim: plain.rim } : null,
    );
    this.view.visible = true;
  }

  // The canvas at the table's size in device pixels; a new texture when it
  // changes.
  private fit(width: number, height: number, pixelScale: number) {
    const w = Math.max(1, Math.round(width * pixelScale));
    const h = Math.max(1, Math.round(height * pixelScale));
    if (!this.canvas || this.canvas.width !== w || this.canvas.height !== h) {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const old = this.sprite.texture;
      this.canvas = canvas;
      this.source = new CanvasSource({ resource: canvas, scaleMode: 'linear' });
      this.sprite.texture = new Texture({ source: this.source });
      if (old && old !== Texture.EMPTY) old.destroy(true);
    }
    const context = this.canvas.getContext('2d');
    if (!context) throw new Error('2D canvas is not available for the crawlers');
    return context;
  }
}
