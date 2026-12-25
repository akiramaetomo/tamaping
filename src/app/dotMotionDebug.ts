import { DOT_WEAVE_MAX_COUNT } from '../sim/dotWeave';
import { ballBodyWaveActs } from '../sim/ballCrawler';
import { bodyWaveActs, crawlerMaxCount, resistanceActs, swayChoice } from '../sim/crawlers';
import type { DotpingSettings } from '../sim/settings';

// The overlay's line for what steers and turns the dots: `Weave`, `Turn
// time`, `Keel`, `Crawl`, `Resistance` and the `Crawler` shape, only while
// one of them acts.
export function dotMotionDebugLines(settings: DotpingSettings): string[] {
  const { particleTurnTime: turnTime, particleKeel: keel } = settings;
  const parts = [
    ...(settings.particleWeave
      ? [settings.particleCount <= DOT_WEAVE_MAX_COUNT
        ? `weave=${Math.round(settings.particleWeaveTurn)}deg/s,${settings.particleWeaveSight.toFixed(1)}s`
        : `weave=off(count>${DOT_WEAVE_MAX_COUNT})`]
      : []),
    ...(turnTime > 0 ? [`turn_time=${turnTime.toFixed(2)}s`] : []),
    ...(turnTime > 0 && keel > 0 ? [`keel=${keel.toFixed(1)}/s`] : []),
    ...crawlerParts(settings),
  ];
  return parts.length > 0 ? [`dots ${parts.join(' ')}`] : [];
}

// The Ball's `Shape` `Crawler` (spec `Proposed: Crawler for the Ball's
// Shape`): `ball_crawler=<build>:<skin>[:<pattern>][:still][:wave=<...>]`
// with the size of its canvas (`canvas=640x384`, device pixels) while drawn.
export function ballCrawlerDebugLines(settings: DotpingSettings, canvas: string | null): string[] {
  if (settings.ballShape !== 'crawler') return [];
  const skin = settings.ballCrawlerSkin === 'snake' ? `snake:${settings.ballCrawlerPattern}` : settings.ballCrawlerSkin;
  const wave = ballBodyWaveActs(settings) ? `:wave=${settings.ballCrawlerWave}` : '';
  const still = settings.ballCrawlerSquirm ? '' : ':still';
  return [`ball_crawler=${settings.ballCrawlerBuild}:${skin}${still}${wave}${canvas ? ` canvas=${canvas}` : ''}`];
}

// `crawler=<build>:<skin>[:still][:wave=<one|two|twoDeep>]
// crawl=<px/s>[,<wander>,turns=<on|off>,sway=<off|gentle|snake|deep>[,pulse]]
// resist=<off|head|body>`, each part as it acts (`sway=off` under a body
// wave), or
// `crawler=off(count>300)` past the count the rules act for (`count>100`
// on `Thread`).
function crawlerParts(settings: DotpingSettings): string[] {
  const crawler = settings.particleShape === 'crawler';
  const resist = resistanceActs(settings) ? settings.particleResistance : 'off';
  if (!crawler && !(settings.particleCrawl > 0) && resist === 'off') return [];
  const most = crawlerMaxCount(settings);
  if (settings.particleCount > most) return [`crawler=off(count>${most})`];
  const skin = settings.particleCrawlerSkin === 'snake'
    ? `snake:${settings.particleCrawlerPattern}`
    : settings.particleCrawlerSkin;
  const waved = bodyWaveActs(settings);
  const wave = waved ? `:wave=${settings.particleCrawlerWave}` : '';
  // `body` also where the wave cannot act (no `:wave=` then): it goes straight.
  const sway = swayChoice(settings);
  const manner = `,${settings.particleCrawlWander},turns=${settings.particleCrawlTurns ? 'on' : 'off'},sway=${sway}${settings.particleCrawlPulse ? ',pulse' : ''}`;
  return [
    ...(crawler ? [`crawler=${settings.particleCrawlerBuild}:${skin}${settings.particleCrawlerSquirm ? '' : ':still'}${wave}`] : []),
    `crawl=${Math.round(settings.particleCrawl)}px/s${settings.particleCrawl > 0 ? manner : ''}`,
    `resist=${resist}`,
  ];
}
