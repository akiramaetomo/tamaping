import { koiPicture } from '../render/koiPictures';
import { KOI_COATS, toggleCoat, type KoiCoat } from '../sim/koi';

// The koi list (spec `Koi skins for the Fish`, `Choosing the coats`): a check box, a small picture and a name for each coat. Any number
// can be ticked, at least one; with `single` (the Ball's one fish) exactly
// one, as radio buttons without `All` and `Kohaku only`. `drawn` false: the koi are not on screen, so
// the list is greyed, and its pictures wait until they are first needed.
// Styles: `koiPicker.css`.

const NAMES: Record<KoiCoat, readonly [name: string, title: string]> = {
  kohaku: ['Kohaku', '紅白'],
  showa: ['Showa', '昭和三色（赤・黒・白）'],
  four: ['Four colors', '赤・黒・白・金'],
  hiutsuri: ['Hi Utsuri', '緋写り（オレンジ・黒）'],
  shiro: ['Shiro Utsuri', '白写り（白・黒）'],
  orange: ['Orange', 'オレンジ黄金'],
  ogon: ['Gold', '山吹黄金'],
  platinum: ['Platinum', 'プラチナ黄金'],
  karasu: ['Karasu', '烏鯉（黒）'],
  wild: ['Wild carp', '野鯉'],
};
// The order on the list: patterned coats, then plain ones.
const LISTED = Object.keys(NAMES) as KoiCoat[];
// Picture pixels; shown at half this size (`koiPicker.css`).
const PICTURE = [128, 68] as const;
// Radio groups need a name of their own per list.
let pickers = 0;

export function koiPicker(
  read: () => readonly KoiCoat[],
  onChange: (coats: KoiCoat[]) => void,
  title = 'Koi',
  drawn = () => true,
  single = false,
) {
  const view = document.createElement('div');
  view.className = 'koi-picker';
  const head = document.createElement('div');
  head.className = 'koi-picker__head';
  const count = document.createElement('span');
  const all = button('All', () => [...KOI_COATS]);
  const one = button('Kohaku only', () => ['kohaku']);
  head.append(count, all, one);
  all.hidden = single;
  one.hidden = single;
  const group = `koi-${(pickers += 1)}`;

  const boxes = LISTED.map((coat) => {
    const item = document.createElement('label');
    item.className = 'koi-picker__item';
    const box = document.createElement('input');
    box.type = single ? 'radio' : 'checkbox';
    if (single) {
      box.name = group;
    }
    box.addEventListener('change', () => change(single ? [coat] : toggleCoat(read(), coat)));
    const name = document.createElement('span');
    [name.textContent, item.title] = NAMES[coat];
    const picture = document.createElement('canvas');
    item.append(box, picture, name);
    return { coat, box, item, picture };
  });
  const grid = document.createElement('div');
  grid.className = 'koi-picker__grid';
  grid.append(...boxes.map(({ item }) => item));
  view.append(head, grid);

  function button(label: string, coats: () => KoiCoat[]) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', () => change(coats()));
    return element;
  }
  function change(coats: KoiCoat[]) {
    onChange(coats);
    refresh();
  }
  let pictured = false;
  function refresh() {
    const coats = read();
    const usable = drawn();
    view.classList.toggle('is-disabled', !usable);
    if (usable && !pictured) {
      pictured = true;
      boxes.forEach(({ coat, picture }) => drawSmall(picture, coat));
    }
    count.textContent = single ? `${title}: ${NAMES[coats[0]][0]}` : `${title} ${coats.length}/${KOI_COATS.length}`;
    for (const { coat, box } of boxes) {
      box.checked = coats.includes(coat);
      // The last one stays: greyed, so it does not look broken.
      box.disabled = !usable || (!single && box.checked && coats.length === 1);
    }
    all.disabled = !usable || coats.length === KOI_COATS.length;
    one.disabled = !usable || (coats.length === 1 && coats[0] === 'kohaku');
  }
  refresh();
  return { view, refresh };
}

// The same fish every time, so the list does not change with the school.
function drawSmall(canvas: HTMLCanvasElement, coat: KoiCoat) {
  [canvas.width, canvas.height] = PICTURE;
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(koiPicture(coat), 0, 0, ...PICTURE);
}
