// The painted koi, kept once made: ticking a coat paints that coat only, and
// the list's small pictures and the school share theirs.

import { dealtCoat, type KoiCoat } from '../sim/koi';
import { KOI_FISH } from './fishBody';
import { paintCoat } from './fishMesh';
import { koiPainter } from './koiPaint';

// Different fish of one coat. A plain metallic coat differs only in tone.
const KOI_DESIGNS = 6;
const PLAIN_DESIGNS = 2;
const PLAIN: readonly KoiCoat[] = ['orange', 'ogon', 'platinum'];

const painted = new Map<string, HTMLCanvasElement>();

export function koiPicture(coat: KoiCoat, design = 0) {
  const seed = 1 + (PLAIN.includes(coat) ? design % PLAIN_DESIGNS : design);
  const key = `${coat} ${seed}`;
  const picture = painted.get(key) ?? paintCoat(koiPainter(coat, seed, false, KOI_FISH), KOI_FISH);
  painted.set(key, picture);
  return picture;
}

// One round of the dealing: fish `i` wears picture `i` modulo the length.
export function koiSchool(coats: readonly KoiCoat[]) {
  return Array.from({ length: coats.length * KOI_DESIGNS }, (_, fish) => {
    const { coat, design } = dealtCoat(fish, coats, KOI_DESIGNS);
    return koiPicture(coat, design);
  });
}
