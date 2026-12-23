// The koi coats a school of fish can wear, and how a work stores the choice:
// the coats' names joined with commas, in the order of `KOI_COATS`. Spec:
// `Koi skins for the Fish`, `Choosing the coats`.

export const KOI_COATS = [
  'kohaku', 'four', 'showa', 'hiutsuri', 'shiro', 'orange', 'ogon', 'platinum', 'karasu', 'wild',
] as const;
export type KoiCoat = (typeof KOI_COATS)[number];

export const DEFAULT_KOI = 'kohaku,showa,ogon';

// Unknown names are dropped; never empty.
export function koiCoats(stored: string): KoiCoat[] {
  const names = stored.split(',');
  const coats = KOI_COATS.filter((coat) => names.includes(coat));
  return coats.length > 0 ? coats : koiCoats(DEFAULT_KOI);
}

export function storedKoi(coats: readonly KoiCoat[]) {
  return koiCoats(coats.join(',')).join(',');
}

// The Ball's fish wears one coat (spec `Proposed: Koi for the Ball's Fish`).
export const DEFAULT_BALL_KOI: KoiCoat = 'kohaku';

// An unknown name, or several, read as one coat: the first known, else Kohaku.
export function ballKoiCoat(stored: string): KoiCoat {
  const names = stored.split(',');
  return KOI_COATS.find((coat) => names.includes(coat)) ?? DEFAULT_BALL_KOI;
}

// The chosen coats with one ticked or unticked. The last one cannot be
// unticked.
export function toggleCoat(chosen: readonly KoiCoat[], coat: KoiCoat): KoiCoat[] {
  const next = KOI_COATS.filter((one) => chosen.includes(one) !== (one === coat));
  return next.length > 0 ? next : [...chosen];
}

// What fish number `fish` wears: the chosen coats are dealt in turn, so each
// is worn by the same number of fish (within one), and so are its designs.
export function dealtCoat(fish: number, chosen: readonly KoiCoat[], designs: number) {
  return { coat: chosen[fish % chosen.length], design: Math.floor(fish / chosen.length) % designs };
}
