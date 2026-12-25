import {
  SETTING_RANGES,
  type CrawlWander,
  type CrawlerBuild,
  type CrawlerPattern,
  type CrawlerSkin,
  type CrawlerWave,
  type DotResistance,
} from '../../sim/settings';
import { bodyWaveActs, swayChoice, swayChoicePatch, type SwayChoice } from '../../sim/crawlers';
import { crawlerMaxCount } from '../../sim/crawlers';
import type { ControlDefinition } from '../controlRegistry';
import { createSettingsSubgroup, createTextSelect } from '../controls';
import { rangeSetting, selectSetting, syncSelectValue, toggleSetting } from '../settingControls';
import type { CardContext } from './cardContext';

// A link to the help page that shows a crawler with leader lines to these
// settings (`crawler-help.html`), opened in a new tab so the work stays.
function helpLink() {
  const link = document.createElement('a');
  link.className = 'hud__help-link';
  // Relative, so it works under the Pages base (`/tamaping/`) too.
  link.href = 'crawler-help.html';
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = 'Crawler help';
  return link;
}

// The soft creatures' controls on the Particles card (spec `Proposed: the
// soft creatures in the app`):
// - under `Shape` `Crawler` (look only): `Build`, `Skin`, the snake's
//   `Pattern` right under `Shape`, in place of the marble skin rows (as the
//   koi rows for `Fish`); first in `Details`, headed by the help link,
//   `Build`, `Squirm` (the user's order, 2026-12-20);
// - in `Details`, for every shape: `Crawl` with `Wander`, `Sharp turns`,
//   `Sway` (with the body wave as its value `Body`) and `Pulse`, and
//   `Resistance`.
export function crawlerRows(ctx: CardContext) {
  const el = (definition: ControlDefinition) => ctx.define(definition);
  const crawler = () => ctx.settings().particleShape === 'crawler';
  // Up to 300 dots, 100 on `Thread` (`crawlerMaxCount`).
  const fits = () => ctx.settings().particleCount <= crawlerMaxCount(ctx.settings());
  const countNote = () => (fits() ? null : `Count up to ${crawlerMaxCount(ctx.settings())}`);

  const build = selectSetting<CrawlerBuild>({
    id: 'particles.crawlerBuild',
    card: 'particles',
    label: 'Build',
    panelLabel: 'Crawler build',
    options: [
      ['stout', 'Stout'],
      ['slender', 'Slender'],
      ['long', 'Long'],
      ['thin', 'Thin'],
      ['thread', 'Thread'],
    ],
    read: () => ctx.settings().particleCrawlerBuild,
    onChange: (value) => ctx.update({ particleCrawlerBuild: value as CrawlerBuild }),
    note: () => (crawler() ? countNote() : 'crawler only'),
  });
  const skinRow = selectSetting<CrawlerSkin>({
    id: 'particles.crawlerSkin',
    card: 'particles',
    label: 'Skin',
    panelLabel: 'Crawler skin',
    options: [
      ['plain', 'Plain'],
      ['larva', 'Larva'],
      ['parasite', 'Parasite'],
      ['snake', 'Snake'],
      ['caterpillar', 'Caterpillar'],
    ],
    read: () => ctx.settings().particleCrawlerSkin,
    onChange: (value) => ctx.update({ particleCrawlerSkin: value as CrawlerSkin }, false),
    enabled: crawler,
  });
  const pattern = el(selectSetting<CrawlerPattern>({
    id: 'particles.crawlerPattern',
    card: 'particles',
    label: 'Pattern',
    panelLabel: 'Crawler pattern',
    options: [
      ['plain', 'Plain'],
      ['stripes', 'Stripes'],
      ['blotches', 'Blotches'],
    ],
    read: () => ctx.settings().particleCrawlerPattern,
    onChange: (value) => ctx.update({ particleCrawlerPattern: value as CrawlerPattern }, false),
    enabled: () => crawler() && ctx.settings().particleCrawlerSkin === 'snake',
    note: () => (ctx.settings().particleCrawlerSkin === 'snake' ? null : 'snake only'),
  }));
  const squirm = el(toggleSetting({
    id: 'particles.crawlerSquirm',
    card: 'particles',
    label: 'Squirm',
    panelLabel: 'Crawler squirm',
    read: () => ctx.settings().particleCrawlerSquirm,
    onChange: (checked) => ctx.update({ particleCrawlerSquirm: checked }, false),
    enabled: crawler,
  }));

  // On the card a row that shows the block it sits in only for `Crawler`
  // (its copies in My Panel stay).
  const hiding = (definition: ControlDefinition, block: HTMLElement) => el({
    ...definition,
    create: (label, changed) => {
      const row = definition.create(label, changed);
      const sync = () => {
        row.sync();
        if (label === null) block.hidden = !crawler();
      };
      sync();
      return { ...row, sync };
    },
  });

  // Under `Shape`: the look a viewer chooses first.
  const line = document.createElement('div');
  line.className = 'hud__crawler';
  line.append(hiding(skinRow, line), pattern);

  // First in `Details`: the help, then the body's form.
  const details = document.createElement('div');
  details.className = 'hud__crawler hud__crawler--details';
  const body = createSettingsSubgroup(helpLink(), [hiding(build, details), squirm]);
  details.append(body);

  const crawling = () => ctx.settings().particleCrawl > 0 && fits();
  const crawl = el(rangeSetting({
    id: 'particles.crawl',
    card: 'particles',
    label: 'Crawl',
    panelLabel: 'Particle crawl',
    min: SETTING_RANGES.particleCrawl[0],
    max: SETTING_RANGES.particleCrawl[1],
    step: 5,
    slider: () => ctx.settings().particleCrawl,
    format: () => (ctx.settings().particleCrawl > 0 ? `${Math.round(ctx.settings().particleCrawl)} px/s` : 'Off'),
    onInput: (value) => ctx.update({ particleCrawl: value }),
    enabled: fits,
  }));
  const wander = el(selectSetting<CrawlWander>({
    id: 'particles.crawlWander',
    card: 'particles',
    label: 'Wander',
    panelLabel: 'Crawl wander',
    options: [
      ['normal', 'Normal'],
      ['low', 'Low'],
    ],
    read: () => ctx.settings().particleCrawlWander,
    onChange: (value) => ctx.update({ particleCrawlWander: value as CrawlWander }),
    enabled: crawling,
  }));
  const turns = el(toggleSetting({
    id: 'particles.crawlTurns',
    card: 'particles',
    label: 'Sharp turns',
    panelLabel: 'Crawl sharp turns',
    read: () => ctx.settings().particleCrawlTurns,
    onChange: (checked) => ctx.update({ particleCrawlTurns: checked }),
    enabled: crawling,
  }));
  const sway = el(swayRow(ctx, fits, countNote));
  const pulse = el(toggleSetting({
    id: 'particles.crawlPulse',
    card: 'particles',
    label: 'Pulse',
    panelLabel: 'Crawl pulse',
    read: () => ctx.settings().particleCrawlPulse,
    onChange: (checked) => ctx.update({ particleCrawlPulse: checked }),
    enabled: crawling,
  }));
  const resistance = el(selectSetting<DotResistance>({
    id: 'particles.resistance',
    card: 'particles',
    label: 'Resistance',
    panelLabel: 'Particle resistance',
    options: [
      ['off', 'Off'],
      ['head', 'Head'],
      ['body', 'Whole body'],
    ],
    read: () => ctx.settings().particleResistance,
    onChange: (value) => ctx.update({ particleResistance: value as DotResistance }),
    enabled: () => fits() && ctx.settings().collisionMode === 'independence-overlapping',
    note: () => (ctx.settings().collisionMode === 'independence-overlapping' ? countNote() : 'overlap only'),
  }));
  return { line, details, crawler, crawl, wander, turns, sway, pulse, resistance };
}

type Wave = Exclude<CrawlerWave, 'off'>;

// `Sway` and the body wave as one choice (spec `Proposed: Sway and Body wave
// as one choice`): `Off` / `Gentle` / `Snake` / `Deep` / `Body`. Under `Body`
// the right half holds the wave count, or `n/a` where the wave cannot act
// (`Stout`, a shape without a body; the head then goes straight). Shown with
// `Crawl` 0 too: a resting body keeps its still wave (user, 2026-12-21); a
// swing does nothing then, and the label says `no crawl`.
function swayRow(ctx: CardContext, fits: () => boolean, countNote: () => string | null): ControlDefinition {
  const choices: Array<[SwayChoice, string]> = [
    ['off', 'Off'],
    ['gentle', 'Gentle'],
    ['snake', 'Snake'],
    ['deep', 'Deep'],
    ['body', 'Body'],
  ];
  const waves: Array<[Wave, string]> = [
    ['one', 'One'],
    ['two', 'Two'],
    ['twoDeep', 'Two deep'],
  ];
  return {
    id: 'particles.crawlSway',
    card: 'particles',
    kind: 'setting',
    panelLabel: 'Crawl sway',
    create: (label, changed) => {
      const labelText = label ?? 'Sway';
      const settings = () => ctx.settings();
      // The count `Body` comes back with after another value (this page only).
      let lastWave: Wave = settings().particleCrawlerWave === 'off' ? 'one' : settings().particleCrawlerWave as Wave;
      const control = createTextSelect<SwayChoice>(labelText, choices, swayChoice(settings()));
      const labelEl = control.wrap.querySelector('span')!;
      control.wrap.classList.add('hud__control--sway');
      const count = createTextSelect<Wave>('', waves, lastWave).input;
      count.setAttribute('aria-label', `${labelText} waves`);
      const na = document.createElement('span');
      na.className = 'hud__sway-na';
      na.textContent = 'n/a';
      const pick = document.createElement('span');
      pick.className = 'hud__sway-pick';
      pick.append(control.input, count, na);
      control.wrap.append(pick);

      const sync = () => {
        const current = settings();
        const choice = swayChoice(current);
        if (current.particleCrawlerWave !== 'off') lastWave = current.particleCrawlerWave as Wave;
        syncSelectValue(control.input, choice);
        syncSelectValue(count, lastWave);
        const enabled = fits();
        control.input.disabled = !enabled;
        count.disabled = !enabled;
        control.wrap.classList.toggle('is-disabled', !enabled);
        const still = choice !== 'off' && choice !== 'body' && current.particleCrawl <= 0;
        const note = !enabled ? countNote() : still ? 'no crawl' : null;
        labelEl.textContent = note ? `${labelText} · ${note}` : labelText;
        control.wrap.classList.toggle('is-noted', note !== null);
        count.hidden = choice !== 'body' || !bodyWaveActs(current);
        na.hidden = choice !== 'body' || bodyWaveActs(current);
      };
      sync();
      control.input.addEventListener('change', () => {
        ctx.update(swayChoicePatch(control.input.value as SwayChoice, lastWave));
        sync();
        changed();
      });
      count.addEventListener('change', () => {
        lastWave = count.value as Wave;
        ctx.update({ particleCrawlerWave: lastWave });
        sync();
        changed();
      });
      return { element: control.wrap, sync };
    },
  };
}

// The Ball's `Shape` `Crawler` (spec `Proposed: Crawler for the Ball's
// Shape`), a look only: under `Shape` the `Skin` and the snake's `Pattern`,
// as on the Particles card; first in `Details`, headed by the help link,
// `Build`, `Squirm` and `Body wave` (the Ball has no `Crawl`, so the body
// wave has a row of its own; `n/a` on `Stout`).
export function ballCrawlerRows(ctx: CardContext) {
  const el = (definition: ControlDefinition) => ctx.define(definition);
  const crawler = () => ctx.settings().ballShape === 'crawler';
  const hiding = (definition: ControlDefinition, block: HTMLElement) => el({
    ...definition,
    create: (label, changed) => {
      const row = definition.create(label, changed);
      const sync = () => {
        row.sync();
        if (label === null) block.hidden = !crawler();
      };
      sync();
      return { ...row, sync };
    },
  });

  const skinRow = selectSetting<CrawlerSkin>({
    id: 'ball.crawlerSkin',
    card: 'ball',
    label: 'Skin',
    panelLabel: 'Ball crawler skin',
    options: [
      ['plain', 'Plain'],
      ['larva', 'Larva'],
      ['parasite', 'Parasite'],
      ['snake', 'Snake'],
      ['caterpillar', 'Caterpillar'],
    ],
    read: () => ctx.settings().ballCrawlerSkin,
    onChange: (value) => ctx.update({ ballCrawlerSkin: value as CrawlerSkin }, false),
    enabled: crawler,
  });
  const pattern = el(selectSetting<CrawlerPattern>({
    id: 'ball.crawlerPattern',
    card: 'ball',
    label: 'Pattern',
    panelLabel: 'Ball crawler pattern',
    options: [
      ['plain', 'Plain'],
      ['stripes', 'Stripes'],
      ['blotches', 'Blotches'],
    ],
    read: () => ctx.settings().ballCrawlerPattern,
    onChange: (value) => ctx.update({ ballCrawlerPattern: value as CrawlerPattern }, false),
    enabled: () => crawler() && ctx.settings().ballCrawlerSkin === 'snake',
    note: () => (ctx.settings().ballCrawlerSkin === 'snake' ? null : 'snake only'),
  }));
  const build = selectSetting<CrawlerBuild>({
    id: 'ball.crawlerBuild',
    card: 'ball',
    label: 'Build',
    panelLabel: 'Ball crawler build',
    options: [
      ['stout', 'Stout'],
      ['slender', 'Slender'],
      ['long', 'Long'],
      ['thin', 'Thin'],
      ['thread', 'Thread'],
    ],
    read: () => ctx.settings().ballCrawlerBuild,
    onChange: (value) => ctx.update({ ballCrawlerBuild: value as CrawlerBuild }),
    note: () => (crawler() ? null : 'crawler only'),
  });
  const squirm = el(toggleSetting({
    id: 'ball.crawlerSquirm',
    card: 'ball',
    label: 'Squirm',
    panelLabel: 'Ball crawler squirm',
    read: () => ctx.settings().ballCrawlerSquirm,
    onChange: (checked) => ctx.update({ ballCrawlerSquirm: checked }, false),
    enabled: crawler,
  }));
  const wave = el(selectSetting<CrawlerWave>({
    id: 'ball.crawlerWave',
    card: 'ball',
    label: 'Body wave',
    panelLabel: 'Ball crawler body wave',
    options: [
      ['off', 'Off'],
      ['one', 'One'],
      ['two', 'Two'],
      ['twoDeep', 'Two deep'],
    ],
    read: () => ctx.settings().ballCrawlerWave,
    onChange: (value) => ctx.update({ ballCrawlerWave: value as CrawlerWave }),
    enabled: () => crawler() && ctx.settings().ballCrawlerBuild !== 'stout',
    note: () => (ctx.settings().ballCrawlerBuild === 'stout' ? 'n/a' : null),
  }));

  const line = document.createElement('div');
  line.className = 'hud__crawler';
  line.append(hiding(skinRow, line), pattern);

  const details = document.createElement('div');
  details.className = 'hud__crawler hud__crawler--details';
  details.append(createSettingsSubgroup(helpLink(), [hiding(build, details), squirm, wave]));
  return { line, details, crawler };
}
