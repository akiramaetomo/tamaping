import type { DotpingSettings } from '../../sim/settings';
import type { ControlDefinition } from '../controlRegistry';

// What a settings card builder needs from the app. Each card in `cards/`
// builds its controls through `define`, reads the current settings through
// `settings()` and changes them only through `update`, so a card holds no copy
// of the settings and knows nothing about presets, pins or My Panel.
export type CardContext = {
  settings(): DotpingSettings;
  // `rebuild`: the physics world is rebuilt (default true). `markPresetCustom`:
  // the preset shows Modified (default true).
  update(patch: Partial<DotpingSettings>, rebuild?: boolean, markPresetCustom?: boolean): void;
  // Registers the control (its live copies and its My Panel pick) and returns
  // the card row.
  define(definition: ControlDefinition): HTMLElement;
};
