import type { ControlDefinition } from './controlRegistry';
import {
  createRange,
  createTextSelect,
  createToggle,
  type RangeControl,
} from './controls';

// Builders that turn a declarative setting spec into a ControlDefinition. The
// same definition creates the source card control and any My Panel copy.

type ControlCardId = ControlDefinition['card'];

type ControlSpecBase = {
  id: string;
  card: ControlCardId;
  label: string;
  panelLabel: string;
};

export type RangeSettingSpec = ControlSpecBase & {
  min: number;
  max: number;
  step: number;
  slider: () => number;
  format: () => string;
  onInput: (value: number) => void;
  enabled?: () => boolean;
  // Width of the value column (a CSS length such as `9.6em`) for values
  // longer than a number, such as `1.25 · major 3rd`, so the text stays on
  // one line over the whole range and the slider does not move as it changes.
  valueWidth?: string;
  // Returns an optional cleanup for when a My Panel copy is removed.
  decorate?: (control: RangeControl) => (() => void) | void;
};

export type SelectSettingSpec<T extends string | number> = ControlSpecBase & {
  options: Array<[T, string]>;
  read: () => T;
  onChange: (value: string) => void;
  title?: string;
  // A short note after the label while the choice does not show, such as
  // `circle only`; the select stays usable.
  note?: () => string | null;
  // Greys the row out while it has no effect (as a range row's `enabled`).
  enabled?: () => boolean;
};

export type ToggleSettingSpec = ControlSpecBase & {
  read: () => boolean;
  onChange: (checked: boolean) => void;
  enabled?: () => boolean;
  // A short note after the label while the toggle has no effect, as for a
  // select (`· no gloss`).
  note?: () => string | null;
  // Layout class used only inside the source card, not in My Panel.
  primaryClassName?: string;
};

export type ActionControlSpec = ControlSpecBase & {
  title: string;
  onClick: (button: HTMLButtonElement) => void;
  primaryClassName?: string;
  // The press changes settings (such as `Spin set`): every other control is
  // synced afterwards, so rows on other cards show the new values.
  changesSettings?: boolean;
};

export function rangeSetting(spec: RangeSettingSpec): ControlDefinition {
  return {
    id: spec.id,
    card: spec.card,
    kind: 'setting',
    panelLabel: spec.panelLabel,
    create: (label, changed) => {
      const control = createRange(label ?? spec.label, spec.min, spec.max, spec.step, spec.slider());
      control.value.textContent = spec.format();
      if (spec.valueWidth) {
        control.wrap.classList.add('hud__control--wide-value');
        control.wrap.style.setProperty('--value-width', spec.valueWidth);
      }
      control.input.addEventListener('input', () => {
        spec.onInput(Number(control.input.value));
        control.value.textContent = spec.format();
        changed();
      });
      const dispose = spec.decorate?.(control) ?? undefined;
      const syncEnabled = () => {
        if (spec.enabled) {
          const enabled = spec.enabled();
          control.input.disabled = !enabled;
          control.wrap.classList.toggle('is-disabled', !enabled);
        }
      };
      syncEnabled();
      return {
        element: control.wrap,
        sync: () => {
          control.input.value = `${spec.slider()}`;
          control.value.textContent = spec.format();
          syncEnabled();
        },
        dispose,
      };
    },
  };
}

export function selectSetting<T extends string | number>(spec: SelectSettingSpec<T>): ControlDefinition {
  return {
    id: spec.id,
    card: spec.card,
    kind: 'setting',
    panelLabel: spec.panelLabel,
    create: (label, changed) => {
      const labelText = label ?? spec.label;
      const control = createTextSelect<T>(labelText, spec.options, spec.read());
      const labelEl = control.wrap.querySelector('span');
      const sync = () => {
        syncSelectValue(control.input, spec.read());
        if (spec.enabled) {
          const enabled = spec.enabled();
          control.input.disabled = !enabled;
          control.wrap.classList.toggle('is-disabled', !enabled);
        }
        if (spec.note && labelEl) {
          const note = spec.note();
          labelEl.textContent = note ? `${labelText} · ${note}` : labelText;
          control.wrap.classList.toggle('is-noted', note !== null);
        }
      };
      sync();
      if (spec.title) {
        control.input.title = spec.title;
      }
      control.input.addEventListener('change', () => {
        spec.onChange(control.input.value);
        // `changed` syncs only the other copies; the note may depend on
        // this choice too.
        if (spec.note) {
          sync();
        }
        changed();
      });
      return {
        element: control.wrap,
        sync,
      };
    },
  };
}

export function toggleSetting(spec: ToggleSettingSpec): ControlDefinition {
  return {
    id: spec.id,
    card: spec.card,
    kind: 'setting',
    panelLabel: spec.panelLabel,
    create: (label, changed) => {
      const labelText = label ?? spec.label;
      const control = createToggle(labelText, spec.read());
      const labelEl = control.wrap.querySelector('span');
      if (label === null && spec.primaryClassName) {
        control.wrap.classList.add(spec.primaryClassName);
      }
      const sync = () => {
        control.input.checked = spec.read();
        if (spec.enabled) {
          const enabled = spec.enabled();
          control.input.disabled = !enabled;
          control.wrap.classList.toggle('is-disabled', !enabled);
        }
        if (spec.note && labelEl) {
          const note = spec.note();
          labelEl.textContent = note ? `${labelText} · ${note}` : labelText;
          control.wrap.classList.toggle('is-noted', note !== null);
        }
      };
      control.input.addEventListener('change', () => {
        spec.onChange(control.input.checked);
        changed();
      });
      sync();
      return { element: control.wrap, sync };
    },
  };
}

export function actionControl(spec: ActionControlSpec): ControlDefinition {
  return {
    id: spec.id,
    card: spec.card,
    kind: 'action',
    panelLabel: spec.panelLabel,
    create: (label, changed) => {
      // The wrapper hosts the pick marker, which cannot be nested inside a button.
      const wrap = document.createElement('span');
      wrap.className = 'hud__action';
      if (label === null && spec.primaryClassName) {
        wrap.classList.add(spec.primaryClassName);
      }
      const button = document.createElement('button');
      button.className = 'hud__button';
      button.type = 'button';
      button.textContent = label ?? spec.label;
      button.title = spec.title;
      button.setAttribute('aria-label', spec.title);
      button.addEventListener('click', () => {
        spec.onClick(button);
        if (spec.changesSettings) {
          changed();
        }
      });
      wrap.append(button);
      return { element: wrap, sync: () => {} };
    },
  };
}

// Selects `value`, adding a generated option when the list lacks it. Earlier
// generated options are removed so non-standard preset values do not pile up.
export function syncSelectValue(select: HTMLSelectElement, value: string | number) {
  const nextValue = `${value}`;
  for (const option of Array.from(select.options)) {
    if (option.dataset.generated === 'true' && option.value !== nextValue) {
      option.remove();
    }
  }
  if (!Array.from(select.options).some((option) => option.value === nextValue)) {
    const option = document.createElement('option');
    option.value = nextValue;
    option.textContent = nextValue;
    option.dataset.generated = 'true';
    select.appendChild(option);
  }
  select.value = nextValue;
}

// Marks above a slider, spread from its left end to its right end (`L`,
// `0`, `R` over `Motor speed`, in the main app and `Spin Lab`). The slider moves into a column under them,
// so it keeps its place in the row.
export function addSliderScale(input: HTMLInputElement, marks: string[]) {
  const column = document.createElement('span');
  column.className = 'hud__scaled';
  const scale = document.createElement('span');
  scale.className = 'hud__scale';
  scale.setAttribute('aria-hidden', 'true');
  for (const mark of marks) {
    const text = document.createElement('span');
    text.textContent = mark;
    scale.append(text);
  }
  input.replaceWith(column);
  column.append(scale, input);
}
