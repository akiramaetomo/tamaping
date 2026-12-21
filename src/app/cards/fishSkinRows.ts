import type { FishSkin } from '../../sim/settings';
import { koiCoats, storedKoi } from '../../sim/koi';
import type { ControlDefinition } from '../controlRegistry';
import { koiPicker } from '../koiPicker';
import { selectSetting } from '../settingControls';
import type { CardContext } from './cardContext';

// The Particles card's `Skin` while `Shape` is `Fish`: `Plain` or `Koi`, and
// under `Koi` the list of coats (spec `Koi skins for the Fish`, `Choosing the
// coats`). `marbleRows` are the rows of the round dots' `Skin`, which show
// with every other shape: the card has one `Skin` at a time.
export function fishSkinRows(ctx: CardContext, marbleRows: readonly HTMLElement[]) {
  const fish = () => ctx.settings().particleShape === 'fish';
  const koiDrawn = () => fish() && ctx.settings().particleFishSkin === 'koi';
  const skin = selectSetting<FishSkin>({
    id: 'particles.fishSkin',
    card: 'particles',
    label: 'Skin',
    panelLabel: 'Fish skin',
    options: [
      ['off', 'Plain'],
      ['koi', 'Koi'],
    ],
    read: () => ctx.settings().particleFishSkin,
    onChange: (value) => ctx.update({ particleFishSkin: value as FishSkin }, false),
    note: () => (fish() ? null : 'fish only'),
  });
  const coats: ControlDefinition = {
    id: 'particles.koi',
    card: 'particles',
    kind: 'setting',
    panelLabel: 'Koi',
    create: (label, changed) => {
      const picker = koiPicker(
        () => koiCoats(ctx.settings().particleKoi),
        (chosen) => {
          ctx.update({ particleKoi: storedKoi(chosen) }, false);
          changed();
        },
        label ?? 'Koi',
        koiDrawn,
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
          marbleRows.forEach((marble) => { marble.hidden = fish() || ctx.settings().particleShape === 'crawler'; });
        }
      };
      sync();
      return { ...row, sync };
    },
  }), ctx.define(coats));
  return { line, koiDrawn };
}
