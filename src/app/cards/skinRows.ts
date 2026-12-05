import {
  fixedSkinColor,
  type BallSkinChoice,
  type DotpingSettings,
  type ParticleSkinChoice,
  type SkinColor,
} from '../../sim/settings';
import type { ControlDefinition } from '../controlRegistry';
import { selectSetting, toggleSetting } from '../settingControls';
import type { CardContext } from './cardContext';

// The `Skin` rows, the same on the Ball and Particles cards (spec `Proposed:
// one skin vocabulary for the Ball and the dots`): the design on the `Skin`
// row, then on the lines under it, in the select column, where its colours
// come from and `Gloss`. Together, so the card shows at a glance what a skin
// offers; the two lines grey out while `Plain`.

type SkinKeys = {
  skin: 'ballSkin' | 'particleSkin';
  color: 'ballSkinColor' | 'particleSkinColor';
  gloss: 'ballSkinGloss' | 'particleSkinGloss';
  shape: 'ballShape' | 'particleShape';
};

const KEYS: Record<'ball' | 'particles', SkinKeys> = {
  ball: { skin: 'ballSkin', color: 'ballSkinColor', gloss: 'ballSkinGloss', shape: 'ballShape' },
  particles: { skin: 'particleSkin', color: 'particleSkinColor', gloss: 'particleSkinGloss', shape: 'particleShape' },
};

const SKIN_NAMES: Record<BallSkinChoice, string> = {
  off: 'Plain',
  glass: 'Glass',
  swirl: 'Swirl',
  catseye: "Cat's eye",
  onionskin: 'Onionskin',
  strobe: 'Strobe',
};

export type SkinRows = {
  // The `Skin` row, then the colours' line and the `Gloss` line.
  rows: HTMLElement[];
  // A skin is chosen and drawn (round bodies only): the body's own rim rows
  // have no effect then.
  skinDrawn: () => boolean;
};

export function skinRows(
  ctx: CardContext,
  card: 'ball' | 'particles',
  choices: readonly (BallSkinChoice | ParticleSkinChoice)[],
): SkinRows {
  const el = (definition: ControlDefinition) => ctx.define(definition);
  const keys = KEYS[card];
  const prefix = card === 'ball' ? 'Ball' : 'Particle';
  const skin = () => ctx.settings()[keys.skin] as BallSkinChoice;
  const skinOn = () => skin() !== 'off';
  const round = () => ctx.settings()[keys.shape] === 'circle';
  const update = (patch: Partial<DotpingSettings>) => ctx.update(patch, false);

  // What is painted on the round body: `Plain` or a skin whose pattern turns
  // with it, under a light that does not turn. With another shape the row
  // says `circle only`.
  const skinRow = el(selectSetting<string>({
    id: `${card}.skin`,
    card,
    label: 'Skin',
    panelLabel: `${prefix} skin`,
    options: choices.map((choice) => [choice, SKIN_NAMES[choice]]),
    read: skin,
    onChange: (value) => update({ [keys.skin]: value } as Partial<DotpingSettings>),
    note: () => (skinOn() && !round() ? 'circle only' : null),
  }));
  // `Palette colors`: the design in greys, tinted by the card's `Color`;
  // `Marble colors`: the marble's own colours. No label of its own on the
  // card (the choices say what it is); My Panel calls it `<Ball|Particle>
  // skin color`. A design with one colour way (`Glass`) greys it out and
  // shows that way, keeping the stored choice for the next design.
  const colorRow = el(selectSetting<SkinColor>({
    id: `${card}.skinColor`,
    card,
    label: '',
    panelLabel: `${prefix} skin color`,
    options: [
      ['tint', 'Palette colors'],
      ['own', 'Marble colors'],
    ],
    read: () => fixedSkinColor(skin()) ?? ctx.settings()[keys.color],
    onChange: (value) => update({ [keys.color]: value } as Partial<DotpingSettings>),
    enabled: () => skinOn() && fixedSkinColor(skin()) === null,
  }));
  // The white highlights; the rim shade and the glow stay without them.
  const glossRow = el(toggleSetting({
    id: `${card}.gloss`,
    card,
    label: 'Gloss',
    panelLabel: `${prefix} gloss`,
    read: () => ctx.settings()[keys.gloss] === 'on',
    onChange: (checked) => update({ [keys.gloss]: checked ? 'on' : 'off' } as Partial<DotpingSettings>),
    enabled: skinOn,
  }));

  return {
    rows: [skinRow, skinSubLine(colorRow), skinSubLine(glossRow)],
    skinDrawn: () => skinOn() && round(),
  };
}

// A line under `Skin` whose row sits in the select column (`style.css`,
// `.hud__skin-sub`).
function skinSubLine(row: HTMLElement) {
  const line = document.createElement('div');
  line.className = 'hud__skin-sub';
  line.append(row);
  return line;
}
