import type { DotpingSettings, FishSkin } from '../../sim/settings';
import { ballKoiCoat, koiCoats, storedKoi } from '../../sim/koi';
import type { ControlDefinition } from '../controlRegistry';
import { koiPicker } from '../koiPicker';
import { selectSetting } from '../settingControls';
import type { CardContext } from './cardContext';

// The card's `Skin` while `Shape` is `Fish`: `Plain` or `Koi`, and under
// `Koi` the list of coats (spec `Koi skins for the Fish`, `Choosing the
// coats`). The dots' school wears any number of coats; the Ball's one fish
// wears one (spec `Proposed: Koi for the Ball's Fish`). `marbleRows` are the
// rows of the round body's `Skin`, which show with every other shape: the
// card has one `Skin` at a time.
export function fishSkinRows(ctx: CardContext, marbleRows: readonly HTMLElement[], card: 'ball' | 'particles' = 'particles') {
  const ball = card === 'ball';
  const shape = () => (ball ? ctx.settings().ballShape : ctx.settings().particleShape);
  const fish = () => shape() === 'fish';
  const fishSkin = () => (ball ? ctx.settings().ballFishSkin : ctx.settings().particleFishSkin);
  const koiDrawn = () => fish() && fishSkin() === 'koi';
  const skin = selectSetting<FishSkin>({
    id: `${card}.fishSkin`,
    card,
    label: 'Skin',
    panelLabel: ball ? 'Ball fish skin' : 'Fish skin',
    options: [
      ['off', 'Plain'],
      ['koi', 'Koi'],
    ],
    read: fishSkin,
    onChange: (value) => ctx.update((ball ? { ballFishSkin: value } : { particleFishSkin: value }) as Partial<DotpingSettings>, false),
    note: () => (fish() ? null : 'fish only'),
  });
  const coats: ControlDefinition = {
    id: `${card}.koi`,
    card,
    kind: 'setting',
    panelLabel: ball ? 'Ball koi' : 'Koi',
    create: (label, changed) => {
      const picker = koiPicker(
        () => (ball ? [ballKoiCoat(ctx.settings().ballKoi)] : koiCoats(ctx.settings().particleKoi)),
        (chosen) => {
          ctx.update(ball ? { ballKoi: chosen[0] } : { particleKoi: storedKoi(chosen) }, false);
          changed();
        },
        label ?? 'Koi',
        koiDrawn,
        ball,
      );
      // On the card the list shows only with koi on screen; in My Panel it
      // is greyed instead.
      const sync = () => {
        picker.view.hidden = label === null && !koiDrawn();
        picker.refresh();
      };
      sync();
      return { element: picker.view, sync };
    },
  };

  const line = document.createElement('div');
  line.className = 'hud__fish-skin';
  line.append(ctx.define({
    ...skin,
    create: (label, changed) => {
      const row = skin.create(label, changed);
      const sync = () => {
        row.sync();
        if (label === null) {
          line.hidden = !fish();
          // `Crawler` has its own skins (`crawlerRows.ts`).
          marbleRows.forEach((marble) => { marble.hidden = fish() || shape() === 'crawler'; });
        }
      };
      sync();
      return { ...row, sync };
    },
  }), ctx.define(coats));
  return { line, koiDrawn };
}
