// The soft creatures' rules in the app: the dots are the heads, the app's
// physics still moves them (walls, the Ball, Gravity, Tilt, Damping), and
// `SoftCrowd` (`softCrowd.ts`, shared with the trial page) adds
//
// - `Crawl`: each dot's own speed along its own heading (a force from
//   pushing off the table; no `Weight`),
// - `Resistance`: overlapping dots resist each other (a contact force),
// - `Sway` and `Pulse`: the push's direction swings, or comes in beats,
// - for `Shape` `Crawler`, the body laid along the head's path (with
//   `Body wave`, across it in a standing wave) and the one order in which
//   bodies lie on each other (look only).
//
// Spec: `Proposed: the soft creatures in the app` (step 2: `Step 2
// proposed: the snake's rows`). Up to `SOFT_MAX_COUNT`
// dots, as for `Weave`; above it nothing here acts and `Crawler` draws as
// `Circle`.

import type { CrawlSway, CrawlerBuild, CrawlerWave, DotpingSettings } from './settings';
import {
  BODY_SWING,
  DOT_BODY,
  LONG_BODY,
  SLENDER_BODY,
  SOFT_MAX_COUNT,
  STOUT_BODY,
  SoftCrowd,
  THIN_BODY,
  THREAD_BODY,
  PULSE_DEPTH,
  SWAY_ANGLE,
  SWAY_DEEP,
  WANDER_CALM,
  WAVE_BEND_DEEP,
  bodyWaveShape,
  type SoftBody,
  type SoftParams,
} from './softCrowd';

// At full overlap, the rate (/s) at which two dots' relative velocity fades:
// "press, then ride over" (spec `Proposed: soft creatures that crawl over
// each other`, the first measurement).
export const CRAWLER_RESISTANCE = 3;

export const CRAWLER_BODIES: Record<CrawlerBuild, SoftBody> = {
  stout: STOUT_BODY,
  slender: SLENDER_BODY,
  long: LONG_BODY,
  thin: THIN_BODY,
  thread: THREAD_BODY,
};

// What `Crawlers` needs of a physics body (Rapier's or the TS engine's).
export type CrawlerBody = {
  translation(): { x: number; y: number };
  linvel(): { x: number; y: number };
  setLinvel(velocity: { x: number; y: number }, wake: boolean): void;
};

export type CrawlerScene = {
  settings: DotpingSettings;
  bodies: readonly CrawlerBody[];
  ids: readonly number[];
  radiusOf: (id: number) => number;
  width: number;
  height: number;
};

// What the renderer draws: the bodies' joints (`joints` per body, head
// first) in the bodies' order, each body's dot id, and the order from the
// bottom of the heap to the top.
export type CrawlersSnapshot = {
  count: number;
  jointsPerBody: number;
  joints: Float64Array;
  squirm: Float64Array;
  radius: Float64Array;
  onTop: Uint8Array;
  order: Int32Array;
  ids: readonly number[];
  build: CrawlerBuild;
};

// The most dots the rules act for: `SOFT_MAX_COUNT` for every build; on a
// measuring page with `?benchcount=`, at least that count
// (`setCrawlerCapProbe`).
export function crawlerMaxCount(_settings: DotpingSettings) {
  return Math.max(SOFT_MAX_COUNT, capProbe);
}

let capProbe = 0;

// Lifts the count cap to `count` for this page (measuring only; 0: none).
export function setCrawlerCapProbe(count: number) {
  capProbe = count;
}

export function crawlerCapProbe() {
  return capProbe;
}

// Whether anything here acts for these settings and this many dots.
export function crawlersAct(settings: DotpingSettings, count: number) {
  if (count <= 0 || count > crawlerMaxCount(settings)) return false;
  return settings.particleShape === 'crawler' || settings.particleCrawl > 0 || resistanceActs(settings);
}

// `Resistance` acts between dots in `Independent overlap` only; in
// `Physical collision` they push each other out.
export function resistanceActs(settings: DotpingSettings) {
  return settings.particleResistance !== 'off' && settings.collisionMode === 'independence-overlapping';
}

// `Sway`'s swing (rad), as on the trial page's `蛇行` row.
export const CRAWL_SWAY_ANGLES: Record<CrawlSway, number> = {
  off: 0,
  gentle: SWAY_ANGLE / 2,
  snake: SWAY_ANGLE,
  deep: SWAY_DEEP,
};

// `Body wave` acts on a `Crawler` of any build but `Stout`, where the wave
// is much longer than the body and 40% of the joints sit at the bend limit.
export function bodyWaveActs(settings: DotpingSettings) {
  return settings.particleShape === 'crawler'
    && settings.particleCrawlerWave !== 'off'
    && settings.particleCrawlerBuild !== 'stout';
}

// The one `Sway` row's value (spec `Proposed: Sway and Body wave as one
// choice`): `body` while a wave count is stored, else the stored swing. A
// work saved with both reads as `body`, which is what it showed.
export type SwayChoice = CrawlSway | 'body';

export function swayChoice(settings: DotpingSettings): SwayChoice {
  return settings.particleCrawlerWave !== 'off' ? 'body' : settings.particleCrawlSway;
}

// What choosing a value writes: only one of the two keys is not `off`.
export function swayChoicePatch(choice: SwayChoice, wave: Exclude<CrawlerWave, 'off'>) {
  return choice === 'body'
    ? { particleCrawlSway: 'off' as CrawlSway, particleCrawlerWave: wave }
    : { particleCrawlSway: choice, particleCrawlerWave: 'off' as CrawlerWave };
}

// The body's wave (radii), as on the trial page's `波の数` row: `one` the
// deep sway's wavelength at `BODY_SWING`; `two` two waves bending at the
// rope's limit; `twoDeep` two waves with tighter bends.
export function crawlerWaveShape(wave: CrawlerWave, body: SoftBody) {
  if (wave === 'off') return { reach: 0, wavelength: 0 };
  if (wave === 'one') return { reach: BODY_SWING, wavelength: 0 };
  return bodyWaveShape(body, 2, wave === 'two' ? body.spacing / body.maxBend : WAVE_BEND_DEEP);
}

export function crawlerParams(settings: DotpingSettings, width: number, height: number): SoftParams {
  const crawler = settings.particleShape === 'crawler';
  const waved = bodyWaveActs(settings);
  const wave = waved
    ? crawlerWaveShape(settings.particleCrawlerWave, CRAWLER_BODIES[settings.particleCrawlerBuild])
    : { reach: 0, wavelength: 0 };
  return {
    resistance: resistanceActs(settings) ? CRAWLER_RESISTANCE : 0,
    // `Whole body` on a dot without a body is the head.
    reach: settings.particleResistance === 'body' && crawler ? 'body' : 'head',
    crawl: settings.particleCrawl,
    turns: settings.particleCrawlTurns,
    wander: settings.particleCrawlWander === 'low' ? WANDER_CALM : 1,
    // Under `Body` the head runs a gently curving path: no sway, also where
    // the wave cannot act (`Stout`, a shape without a body): it goes straight.
    sway: swayChoice(settings) === 'body' ? 0 : CRAWL_SWAY_ANGLES[settings.particleCrawlSway],
    pulse: settings.particleCrawlPulse ? PULSE_DEPTH : 0,
    undulate: wave.reach,
    bodyWave: wave.wavelength,
    width,
    height,
  };
}

export class Crawlers {
  private crowd: SoftCrowd | null = null;
  private ids: number[] = [];
  private build: CrawlerBuild = 'slender';
  // The velocities as the drive left them, to see how `Weave` turned them.
  private drivenX = new Float64Array(0);
  private drivenY = new Float64Array(0);

  // A fresh start of the scene (`Reset`, `Restart`, a preset switch): nothing
  // of the crowd before carries over; each dot heads where it now moves, its
  // body straight behind it. Laid at once, so a frame drawn before the next
  // step shows the bodies.
  restart(scene: CrawlerScene) {
    this.crowd = null;
    this.sync(scene);
  }

  // Before the physics step: the drive, then `weave` (the app's `Weave`,
  // which steers the same velocities), whose turn becomes each dot's own
  // heading, then the resistance.
  before(dt: number, scene: CrawlerScene, weave: () => void) {
    const crowd = this.sync(scene);
    if (!crowd) {
      weave();
      return;
    }
    const { settings, bodies } = scene;
    const params = crawlerParams(settings, scene.width, scene.height);
    this.read(crowd, bodies);
    const driving = params.crawl > 0;
    if (driving) {
      crowd.drive(dt, params);
      this.write(crowd, bodies);
      this.drivenX = Float64Array.from(crowd.vx);
      this.drivenY = Float64Array.from(crowd.vy);
    }
    weave();
    if (driving && settings.particleWeave) {
      this.read(crowd, bodies);
      for (let i = 0; i < crowd.count; i += 1) {
        const before = Math.atan2(this.drivenY[i], this.drivenX[i]);
        const after = Math.atan2(crowd.vy[i], crowd.vx[i]);
        const turn = Math.atan2(Math.sin(after - before), Math.cos(after - before));
        if (turn !== 0 && Number.isFinite(turn)) crowd.turnBy(i, turn);
      }
    }
    if (settings.particleShape === 'crawler' || params.resistance > 0) {
      this.read(crowd, bodies);
      crowd.meetOthers(dt, params);
      if (params.resistance > 0) this.write(crowd, bodies);
    }
  }

  // After the physics step: headings at the walls, and the bodies laid
  // along where the heads went.
  after(dt: number, scene: CrawlerScene) {
    const crowd = this.crowd;
    if (!crowd || !crawlersAct(scene.settings, scene.bodies.length) || crowd.count !== scene.bodies.length) {
      return;
    }
    const params = crawlerParams(scene.settings, scene.width, scene.height);
    this.read(crowd, scene.bodies);
    if (params.crawl > 0) {
      let fastest = 0;
      for (let i = 0; i < crowd.count; i += 1) fastest = Math.max(fastest, Math.hypot(crowd.vx[i], crowd.vy[i]));
      crowd.meetWalls(1 + fastest * dt, params);
    }
    crowd.trace(dt, params);
  }

  snapshot(settings: DotpingSettings): CrawlersSnapshot | null {
    const crowd = this.crowd;
    if (!crowd || settings.particleShape !== 'crawler') return null;
    return {
      count: crowd.count,
      jointsPerBody: crowd.body.joints,
      joints: crowd.joints,
      squirm: crowd.squirm,
      radius: crowd.radius,
      onTop: crowd.onTop,
      order: crowd.drawOrder(),
      ids: this.ids,
      build: this.build,
    };
  }

  // The crowd for this scene: kept while the dots, their sizes and the
  // build stay; else made anew from where the dots are.
  private sync({ settings, bodies, ids, radiusOf }: CrawlerScene) {
    if (!crawlersAct(settings, bodies.length)) {
      this.crowd = null;
      return null;
    }
    const crawler = settings.particleShape === 'crawler';
    const body = crawler ? CRAWLER_BODIES[settings.particleCrawlerBuild] : DOT_BODY;
    const crowd = this.crowd;
    let same = crowd !== null && crowd.count === bodies.length && crowd.body === body;
    for (let i = 0; same && i < bodies.length; i += 1) {
      same = this.ids[i] === ids[i] && crowd!.radius[i] === radiusOf(ids[i]);
    }
    if (same) return crowd;
    const next = new SoftCrowd(bodies.length, radiusOf(ids[0]), 0, 1, 1, Math.random, body);
    for (let i = 0; i < bodies.length; i += 1) {
      const position = bodies[i].translation();
      const velocity = bodies[i].linvel();
      next.radius[i] = radiusOf(ids[i]);
      const moving = Math.hypot(velocity.x, velocity.y) > 1e-6;
      next.place(i, position.x, position.y, moving ? Math.atan2(velocity.y, velocity.x) : Math.random() * Math.PI * 2);
      next.vx[i] = velocity.x;
      next.vy[i] = velocity.y;
    }
    this.crowd = next;
    this.ids = ids.slice();
    this.build = settings.particleCrawlerBuild;
    return next;
  }

  private read(crowd: SoftCrowd, bodies: readonly CrawlerBody[]) {
    for (let i = 0; i < crowd.count; i += 1) {
      const position = bodies[i].translation();
      const velocity = bodies[i].linvel();
      crowd.x[i] = position.x;
      crowd.y[i] = position.y;
      crowd.vx[i] = velocity.x;
      crowd.vy[i] = velocity.y;
    }
  }

  private write(crowd: SoftCrowd, bodies: readonly CrawlerBody[]) {
    for (let i = 0; i < crowd.count; i += 1) {
      bodies[i].setLinvel({ x: crowd.vx[i], y: crowd.vy[i] }, true);
    }
  }
}
