import type { ControlDefinition } from '../controlRegistry';
import { rangeSetting } from '../settingControls';
import type { CardContext } from './cardContext';

// The Interaction card rows: Wall Bounce, Wall friction, Contact Bounce and
// Friction.
export function buildInteractionCard(ctx: CardContext): HTMLElement[] {
  const el = (definition: ControlDefinition) => ctx.define(definition);

  const wallBounce = el(rangeSetting({
    id: 'interaction.wallBounce',
    card: 'interaction',
    label: 'Wall Bounce',
    panelLabel: 'Wall Bounce',
    min: 0,
    max: 1,
    step: 0.01,
    slider: () => ctx.settings().wallRestitution,
    format: () => ctx.settings().wallRestitution.toFixed(2),
    onInput: (value) => ctx.update({ wallRestitution: value }),
  }));
  const wallFriction = el(rangeSetting({
    id: 'interaction.wallFriction',
    card: 'interaction',
    label: 'Wall friction',
    panelLabel: 'Wall friction',
    // How much the walls grip, times each body's own Friction (Rapier's
    // Multiply rule). Square scale like Friction.
    min: 0,
    max: 1,
    step: 0.005,
    slider: () => Math.sqrt(Math.max(ctx.settings().wallFriction, 0)),
    format: () => ctx.settings().wallFriction.toFixed(3),
    onInput: (position) => {
      ctx.update({ wallFriction: Math.round(position * position * 10000) / 10000 });
    },
  }));
  const contactBounce = el(rangeSetting({
    id: 'interaction.contactBounce',
    card: 'interaction',
    label: 'Contact Bounce',
    panelLabel: 'Contact Bounce',
    min: 0,
    max: 1,
    step: 0.01,
    slider: () => ctx.settings().contactRestitution,
    format: () => ctx.settings().contactRestitution.toFixed(2),
    onInput: (value) => ctx.update({ contactRestitution: value }),
  }));
  const friction = el(rangeSetting({
    id: 'interaction.friction',
    card: 'interaction',
    label: 'Friction',
    panelLabel: 'Friction',
    // 0 to 1 on a square scale (value = position^2), so small values keep
    // fine steps and the rolling regime near 1 is reachable.
    min: 0,
    max: 1,
    step: 0.005,
    slider: () => Math.sqrt(Math.max(ctx.settings().controlBallFriction, 0)),
    format: () => ctx.settings().controlBallFriction.toFixed(3),
    onInput: (position) => {
      const value = Math.round(position * position * 10000) / 10000;
      ctx.update({
        controlBallFriction: value,
        particleFriction: value,
      });
    },
  }));

  return [wallBounce, wallFriction, contactBounce, friction];
}
