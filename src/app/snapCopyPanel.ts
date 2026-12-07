import type { PresetSnapshot, PresetSnapshotSlots } from '../sim/presets';
import { snapChangedGroups, type SnapCopyGroup } from './snapCopy';

// The `Copy diff` button and its list on the Snap card (Settings only).
// Spec: `Proposed: copy a change to other snaps`.

export type SnapCopyPanelDeps = {
  slots(): PresetSnapshotSlots;
  // The slot last pressed or recorded, or null.
  base(): number | null;
  current(): PresetSnapshot;
  // The name of a control, as My Panel shows it.
  label(id: string): string;
  // Opening the list disarms `Rec` / `Del`.
  opened(): void;
  apply(groups: readonly SnapCopyGroup[], targets: readonly number[]): void;
};

export class SnapCopyPanel {
  readonly button: HTMLButtonElement;
  readonly element: HTMLDivElement;
  private isOpen = false;
  // Kept by id while the list is rebuilt, so a later change keeps the
  // author's choices.
  private readonly unchecked = new Set<string>();
  private readonly targets = new Set<number>();
  private readonly titleEl: HTMLParagraphElement;
  private readonly listEl: HTMLDivElement;
  private readonly targetsEl: HTMLDivElement;
  private readonly applyButton: HTMLButtonElement;

  constructor(private readonly deps: SnapCopyPanelDeps) {
    const button = document.createElement('button');
    button.className = 'hud__button hud__snapshot-mode hud__snapshot-copy';
    button.type = 'button';
    button.textContent = 'Copy diff';
    button.addEventListener('click', () => (this.isOpen ? this.close() : this.open()));
    this.button = button;

    const element = document.createElement('div');
    element.className = 'hud__snap-copy';
    element.hidden = true;
    this.titleEl = document.createElement('p');
    this.titleEl.className = 'hud__snap-copy-title';
    this.listEl = document.createElement('div');
    this.listEl.className = 'hud__snap-copy-list';
    const to = document.createElement('div');
    to.className = 'hud__snap-copy-to';
    const toLabel = document.createElement('span');
    toLabel.textContent = 'To';
    this.targetsEl = document.createElement('div');
    this.targetsEl.className = 'hud__snap-copy-slots';
    to.append(toLabel, this.targetsEl);
    const actions = document.createElement('div');
    actions.className = 'hud__snap-copy-actions';
    this.applyButton = this.actionButton('Apply', () => this.apply());
    actions.append(this.applyButton, this.actionButton('Cancel', () => this.close()));
    element.append(this.titleEl, this.listEl, to, actions);
    this.element = element;
  }

  get opened() {
    return this.isOpen;
  }

  close() {
    if (!this.isOpen) {
      return;
    }
    this.isOpen = false;
    this.element.hidden = true;
    this.sync(false);
  }

  // Call after any change to the settings, the slots or the base.
  sync(pinned: boolean) {
    const base = this.deps.base();
    const slots = this.deps.slots();
    const baseSlot = base === null ? null : slots[base];
    const changed = baseSlot ? snapChangedGroups(baseSlot, this.deps.current()) : [];
    if (pinned || !baseSlot) {
      this.isOpen = false;
    }
    this.button.hidden = pinned;
    this.button.disabled = !this.isOpen && changed.length === 0;
    this.button.setAttribute('aria-pressed', `${this.isOpen}`);
    this.button.title = this.isOpen
      ? 'Close the list'
      : baseSlot
        ? `Copy the settings changed since slot ${base! + 1} into other slots`
        : 'Press a slot, change settings, then copy the changes into other slots';
    this.button.setAttribute('aria-label', this.button.title);
    this.element.hidden = !this.isOpen;
    if (!this.isOpen || base === null) {
      return;
    }
    this.render(base, slots, changed);
  }

  private open() {
    const slots = this.deps.slots();
    this.unchecked.clear();
    this.targets.clear();
    slots.forEach((slot, index) => {
      if (slot) {
        this.targets.add(index);
      }
    });
    this.isOpen = true;
    this.deps.opened();
    this.sync(false);
  }

  private render(base: number, slots: PresetSnapshotSlots, changed: SnapCopyGroup[]) {
    this.titleEl.textContent = changed.length > 0
      ? `Changed since slot ${base + 1}`
      : `No changes since slot ${base + 1}`;
    this.listEl.replaceChildren(...changed.map((group) => {
      const row = document.createElement('label');
      row.className = 'hud__snap-copy-item';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = !this.unchecked.has(group.id);
      box.addEventListener('change', () => {
        if (box.checked) {
          this.unchecked.delete(group.id);
        } else {
          this.unchecked.add(group.id);
        }
        this.syncApply(changed);
      });
      const text = document.createElement('span');
      text.textContent = this.deps.label(group.id);
      row.append(box, text);
      return row;
    }));
    this.targetsEl.replaceChildren(...slots.map((slot, index) => {
      const button = document.createElement('button');
      button.className = 'hud__button hud__snap-copy-slot';
      button.type = 'button';
      button.textContent = `${index + 1}`;
      button.disabled = !slot;
      button.classList.toggle('is-empty', !slot);
      const on = Boolean(slot) && this.targets.has(index);
      button.setAttribute('aria-pressed', `${on}`);
      button.title = !slot ? `Slot ${index + 1} is empty` : `Copy into slot ${index + 1}`;
      button.addEventListener('click', () => {
        if (this.targets.has(index)) {
          this.targets.delete(index);
        } else {
          this.targets.add(index);
        }
        button.setAttribute('aria-pressed', `${this.targets.has(index)}`);
        this.syncApply(changed);
      });
      return button;
    }));
    this.syncApply(changed);
  }

  private chosen(changed: SnapCopyGroup[]) {
    const slots = this.deps.slots();
    return {
      groups: changed.filter((group) => !this.unchecked.has(group.id)),
      targets: [...this.targets].filter((index) => slots[index]).sort((a, b) => a - b),
    };
  }

  private syncApply(changed: SnapCopyGroup[]) {
    const { groups, targets } = this.chosen(changed);
    this.applyButton.disabled = groups.length === 0 || targets.length === 0;
  }

  private apply() {
    const base = this.deps.base();
    const baseSlot = base === null ? null : this.deps.slots()[base];
    if (!baseSlot) {
      return;
    }
    const { groups, targets } = this.chosen(snapChangedGroups(baseSlot, this.deps.current()));
    if (groups.length === 0 || targets.length === 0) {
      return;
    }
    this.isOpen = false;
    this.deps.apply(groups, targets);
  }

  private actionButton(text: string, onClick: () => void) {
    const button = document.createElement('button');
    button.className = 'hud__button';
    button.type = 'button';
    button.textContent = text;
    button.addEventListener('click', onClick);
    return button;
  }
}
