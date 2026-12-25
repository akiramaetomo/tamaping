// The Ball's `Shape` `Crawler`: the Ball is the head of one big crawler, and
// its body follows the head's path like a rope (`SoftCrowd.trace`), as a
// dot's body does. A look only: nothing here moves the Ball or touches a
// dot. Spec: `Proposed: Crawler for the Ball's Shape`.
//
// - The body is drawn at a scale where its widest part is the Ball's disc
//   (decision A), so a slender or thin build is longer than the dots' at the
//   same radius (`ballCrawlerScale`).
// - The squirm and the body wave run with the distance the Ball moves,
//   whoever moves it (the Ball has no `Crawl`).
// - The head points the way the Ball last moved; a Ball spinning in place
//   does not show its spin (decision C).
// - At a fresh start, when the Ball appears again (`Ball mode` `Touch`) or
//   jumps further than its body is long, the body is laid straight behind it.

import { CRAWLER_BODIES, crawlerWaveShape, type CrawlersSnapshot } from './crawlers';
import type { DotpingSettings } from './settings';
import { SoftCrowd, type SoftBody, type SoftParams } from './softCrowd';

// The scale (body radius over Ball radius) at which the build's widest disc
// is the Ball's disc: 1 for `Stout`, 2 for `Slender` and `Long`, 4 for `Thin` and
// `Thread`.
export function ballCrawlerScale(body: SoftBody) {
  let widest = 0;
  for (const [, radius] of body.discs) widest = Math.max(widest, radius);
  return widest > 0 ? 1 / widest : 1;
}

// `Body wave` acts on the Ball's `Crawler` of any build but `Stout`, as on
// the dots'.
export function ballBodyWaveActs(settings: DotpingSettings) {
  return settings.ballShape === 'crawler' && settings.ballCrawlerWave !== 'off' && settings.ballCrawlerBuild !== 'stout';
}

export function ballCrawlerParams(settings: DotpingSettings): SoftParams {
  const wave = ballBodyWaveActs(settings)
    ? crawlerWaveShape(settings.ballCrawlerWave, CRAWLER_BODIES[settings.ballCrawlerBuild])
    : { reach: 0, wavelength: 0 };
  return { resistance: 0, reach: 'off', crawl: 0, undulate: wave.reach, bodyWave: wave.wavelength, width: 1, height: 1 };
}

export type BallHead = { x: number; y: number; vx: number; vy: number; radius: number };

// Below this speed (px/s) the Ball is taken as still: its heading stays.
const STILL_SPEED = 1e-3;
const ONE = [0] as const;

export class BallCrawler {
  private crowd: SoftCrowd | null = null;
  private key = '';
  private present = false;
  // Where the head last pointed (rad); up until the Ball first moves.
  private heading = -Math.PI / 2;

  // A fresh start (`Reset`, `Restart`, a preset switch): laid anew, straight
  // behind the Ball.
  restart() {
    this.crowd = null;
  }

  // After the physics step: the body follows where the Ball went.
  after(dt: number, settings: DotpingSettings, ball: BallHead, present: boolean) {
    if (settings.ballShape !== 'crawler' || !present) {
      this.crowd = null;
      this.present = present;
      return;
    }
    if (Math.hypot(ball.vx, ball.vy) > STILL_SPEED) this.heading = Math.atan2(ball.vy, ball.vx);
    const crowd = this.sync(settings, ball);
    const params = ballCrawlerParams(settings);
    crowd.heading[0] = this.heading;
    crowd.advance(0, Math.hypot(ball.x - crowd.x[0], ball.y - crowd.y[0]), params);
    crowd.x[0] = ball.x;
    crowd.y[0] = ball.y;
    crowd.trace(dt, params);
  }

  // What the renderer draws, in the dots' form (one body); null while the
  // shape is another or the Ball is away.
  snapshot(settings: DotpingSettings, ball: BallHead, present: boolean): CrawlersSnapshot | null {
    if (settings.ballShape !== 'crawler' || !present) return null;
    const crowd = this.sync(settings, ball);
    return {
      count: 1,
      jointsPerBody: crowd.body.joints,
      joints: crowd.joints,
      squirm: crowd.squirm,
      radius: crowd.radius,
      onTop: Uint8Array.of(1),
      order: Int32Array.of(0),
      ids: ONE,
      build: settings.ballCrawlerBuild,
    };
  }

  // The body for these settings: kept while the build and the Ball's size
  // stay and the Ball stayed in play; else laid straight behind the Ball.
  private sync(settings: DotpingSettings, ball: BallHead) {
    const body = CRAWLER_BODIES[settings.ballCrawlerBuild];
    const radius = ball.radius * ballCrawlerScale(body);
    const key = `${settings.ballCrawlerBuild}:${radius}`;
    if (this.crowd && this.key === key && this.present) return this.crowd;
    const crowd = new SoftCrowd(1, radius, 0, 1, 1, Math.random, body);
    crowd.place(0, ball.x, ball.y, this.heading);
    this.crowd = crowd;
    this.key = key;
    this.present = true;
    return crowd;
  }
}
