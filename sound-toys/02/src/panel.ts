// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import type { Control } from './controls';
import { describe, type Midi } from './midi';

/**
 * The drawer's controls: MIDI (connect, and Map), then every control, grouped, each with what's mapped
 * to it. In Map mode, choosing a control picks it for the next knob or pad moved (its × unmaps it).
 */
export class Panel {
  private readonly rows = new Map<string, { row: HTMLElement; input?: HTMLInputElement; button?: HTMLButtonElement; badge: HTMLElement }>();
  private readonly status: HTMLElement;
  private readonly connect: HTMLButtonElement;
  private readonly mapButton: HTMLButtonElement;
  /** The slider being dragged (left alone while it is). */
  private grabbed: HTMLInputElement | null = null;

  constructor(
    root: HTMLElement,
    private readonly controls: Control[],
    private readonly midi: Midi,
  ) {
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      return e;
    };

    // MIDI.
    const head = el('div', 'midi');
    this.status = el('p', 'midi-status');
    const buttons = el('div', 'midi-buttons');
    this.connect = el('button', 'pill', 'Connect');
    this.connect.type = 'button';
    this.connect.addEventListener('click', () => void midi.connect());
    this.mapButton = el('button', 'pill', 'Map');
    this.mapButton.type = 'button';
    this.mapButton.addEventListener('click', () => midi.setLearning(!midi.learning));
    const reset = el('button', 'pill quiet', 'Reset map');
    reset.type = 'button';
    reset.addEventListener('click', () => midi.reset());
    buttons.append(this.connect, this.mapButton, reset);
    head.append(el('h2', '', 'MIDI'), this.status, buttons);
    root.append(head);

    // The controls, by group.
    let list: HTMLElement | null = null;
    let group = '';
    for (const c of controls) {
      if (c.group !== group) {
        group = c.group;
        root.append(el('h2', '', group));
        list = el('ul', 'controls');
        root.append(list);
      }
      const row = el('li', `control ${c.kind}`);
      row.dataset.id = c.id;
      const label = el('span', 'label', c.label);
      const badge = el('span', 'badge');
      const entry: { row: HTMLElement; input?: HTMLInputElement; button?: HTMLButtonElement; badge: HTMLElement } = {
        row,
        badge,
      };
      row.append(label);
      if (c.kind === 'range') {
        const input = el('input');
        input.type = 'range';
        input.min = '0';
        input.max = '1000';
        input.addEventListener('input', () => c.set?.(Number(input.value) / 1000));
        input.addEventListener('pointerdown', () => (this.grabbed = input));
        row.append(input);
        entry.input = input;
      } else {
        const button = el('button', 'pill');
        button.type = 'button';
        button.addEventListener('click', () => {
          c.press?.();
          this.refresh();
        });
        row.append(button);
        entry.button = button;
      }
      row.append(badge);
      // Map mode: choosing the row picks the control (the control itself isn't touched meanwhile).
      row.addEventListener(
        'pointerdown',
        (e) => {
          if (!midi.learning) return;
          e.preventDefault();
          e.stopPropagation();
          if ((e.target as HTMLElement).closest('.badge') && midi.sourcesOf(c.id).length) midi.clear(c.id);
          else midi.pick(c.id);
        },
        true,
      );
      row.addEventListener('click', (e) => {
        if (midi.learning) e.stopPropagation();
      }, true);
      list?.append(row);
      this.rows.set(c.id, entry);
    }
    window.addEventListener('pointerup', () => (this.grabbed = null));
    midi.listen(() => this.refresh());
    this.refresh();
  }

  /** Shows every control as it is now. */
  refresh(): void {
    const { midi } = this;
    this.status.textContent = midi.status;
    this.status.classList.toggle('live', midi.connected);
    this.connect.hidden = midi.connected;
    this.mapButton.textContent = midi.learning ? 'Done' : 'Map';
    this.mapButton.classList.toggle('on', midi.learning);
    document.body.classList.toggle('mapping', midi.learning);
    for (const c of this.controls) {
      const r = this.rows.get(c.id);
      if (!r) continue;
      if (r.input && this.grabbed !== r.input) r.input.value = String(Math.round((c.value?.() ?? 0) * 1000));
      if (r.button) {
        r.button.textContent = c.text?.() ?? (c.kind === 'toggle' ? (c.on?.() ? 'On' : 'Off') : '↵');
        r.button.classList.toggle('on', c.kind === 'toggle' && Boolean(c.on?.()));
      }
      const sources = midi.sourcesOf(c.id);
      r.badge.textContent = sources.length ? sources.map(describe).join(', ') + (midi.learning ? ' ×' : '') : midi.learning ? '—' : '';
      r.row.classList.toggle('picked', midi.target === c.id);
    }
  }
}
