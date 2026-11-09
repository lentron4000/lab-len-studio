// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { C3, nameOf, type Instrument } from './instrument';

/**
 * The computer keyboard as a keybed, laid out as Ableton lays it: A to K a white-key octave from C, with
 * the sharps on the row above (W E, T Y U), running on to F on the apostrophe. Z and X shift the octave,
 * C and V the velocity. Caps Lock turns the arpeggiator on (its light shows it), Q steps its pattern and I
 * its rate, and Tab is Hold. Comma and full stop step through the sounds. With Shift held, the letters go
 * back to the tunnel.
 *
 * On screen, a slim strip of keys along the bottom: they light as they're held, and glow as they sound.
 * Tap or click them to play too. Above them, the arp, lit while it's on (click it to turn it on or off).
 */

/** Each key's place on the keybed, in semitones from its first C. */
const NOTES: Record<string, number> = {
  KeyA: 0,
  KeyW: 1,
  KeyS: 2,
  KeyE: 3,
  KeyD: 4,
  KeyF: 5,
  KeyT: 6,
  KeyG: 7,
  KeyY: 8,
  KeyH: 9,
  KeyU: 10,
  KeyJ: 11,
  KeyK: 12,
  KeyO: 13,
  KeyL: 14,
  KeyP: 15,
  Semicolon: 16,
  Quote: 17,
};
const WHITE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17];
/** Each key's letter, as printed on it. */
const LETTERS = Object.fromEntries(
  Object.entries(NOTES).map(([code, offset]) => [offset, { Semicolon: ';', Quote: '’' }[code] ?? code.slice(3)]),
);
const SPAN = 18;

export class Keybed {
  private readonly keys: { offset: number; el: HTMLElement }[] = [];
  private readonly root: HTMLElement;
  private readonly arp: HTMLButtonElement;
  private readonly octave: HTMLElement;
  /** Caps Lock as last seen (Hold follows it when it changes; a MIDI pedal can hold too). */
  private caps: boolean | null = null;

  constructor(
    parent: HTMLElement,
    private readonly instrument: Instrument,
    /** Says a change (the sound, the octave, the arp…) for a moment. */
    private readonly say: (text: string) => void,
  ) {
    this.root = document.createElement('div');
    this.root.id = 'keybed';
    const row = document.createElement('div');
    row.className = 'keys';
    row.setAttribute('aria-hidden', 'true');
    this.arp = document.createElement('button');
    this.arp.type = 'button';
    this.arp.className = 'arp';
    this.arp.textContent = 'Arp';
    this.arp.addEventListener('click', () => {
      this.arp.blur(); // (so Space goes on starting and stopping)
      this.instrument.toggleArp();
      this.sayArp();
    });
    this.root.append(this.arp, row);
    const whites = WHITE.length;
    for (let offset = 0; offset < SPAN; offset++) {
      const el = document.createElement('div');
      const white = WHITE.indexOf(offset);
      el.className = white >= 0 ? 'key white' : 'key black';
      el.textContent = LETTERS[offset];
      if (white < 0) el.style.left = `${(WHITE.filter((w) => w < offset).length / whites) * 100}%`;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.instrument.noteDown(`p${e.pointerId}`, this.base() + offset);
      });
      this.keys.push({ offset, el });
    }
    // White keys first; the black ones over them.
    for (const white of [true, false])
      for (const { el } of this.keys) if (el.classList.contains('white') === white) row.appendChild(el);
    const lift = (e: PointerEvent) => this.instrument.noteUp(`p${e.pointerId}`);
    window.addEventListener('pointerup', lift);
    window.addEventListener('pointercancel', lift);
    window.addEventListener('blur', () => this.instrument.allUp());
    parent.appendChild(this.root);

    // Bottom left: the octave, between its keys (Z down, X up), each clickable.
    const legend = document.createElement('div');
    legend.id = 'octave';
    const stepper = (letter: string, by: number, label: string) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'step';
      b.innerHTML = `<kbd>${letter}</kbd>`;
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => {
        b.blur();
        this.stepOctave(by);
      });
      return b;
    };
    this.octave = document.createElement('span');
    this.octave.className = 'value';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = 'Oct';
    legend.append(stepper('Z', -1, 'Octave down'), name, this.octave, stepper('X', 1, 'Octave up'));
    parent.appendChild(legend);
    instrument.listen(() => this.render());
    this.render();
  }

  /** A key down: true if it was the keybed's. */
  down(e: KeyboardEvent): boolean {
    this.followCaps(e);
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
    const ins = this.instrument;
    const offset = NOTES[e.code];
    if (offset !== undefined) {
      ins.noteDown(e.code, this.base() + offset);
      return true;
    }
    switch (e.code) {
      case 'CapsLock':
        return true;
      case 'KeyZ':
      case 'KeyX':
        this.stepOctave(e.code === 'KeyX' ? 1 : -1);
        return true;
      case 'KeyC':
      case 'KeyV':
        ins.stepVelocity(e.code === 'KeyV' ? 1 : -1);
        this.say(`Velocity ${ins.velocity}`);
        return true;
      case 'Comma':
      case 'Period':
        ins.stepPreset(e.code === 'Period' ? 1 : -1);
        this.say(ins.sound.name);
        return true;
      case 'Tab':
        e.preventDefault();
        ins.setHold(!ins.hold);
        this.say(ins.hold ? 'Hold · on' : 'Hold · off');
        return true;
      case 'KeyQ':
        ins.stepMode();
        this.say(`Arp · ${ins.modeName}`);
        return true;
      case 'KeyI':
        ins.stepRate();
        this.say(`Arp · ${ins.rateName}`);
        return true;
    }
    return false;
  }

  /** A key up. */
  up(e: KeyboardEvent): void {
    this.followCaps(e);
    this.instrument.noteUp(e.code);
  }

  /** Lights the keys in the tunnel's colour. */
  set glow(colour: string) {
    this.root.style.setProperty('--glow', colour);
  }

  private base(): number {
    return C3 + 12 * this.instrument.octave;
  }

  /** The arp follows Caps Lock, when it changes (its light, then, shows whether the arp is on). */
  private followCaps(e: KeyboardEvent): void {
    const on = e.getModifierState?.('CapsLock') ?? false;
    if (on === this.caps) return;
    this.caps = on;
    if (on === this.instrument.arpOn) return;
    this.instrument.toggleArp();
    this.sayArp();
  }

  private stepOctave(by: number): void {
    const ins = this.instrument;
    ins.stepOctave(by);
    this.say(`Octave ${ins.octave > 0 ? '+' : ''}${ins.octave} · ${nameOf(this.base())}`);
  }

  private sayArp(): void {
    const ins = this.instrument;
    this.say(ins.arpOn ? `Arp · ${ins.modeName} ${ins.rateName}` : 'Arp · off');
  }

  private render(): void {
    const oct = this.instrument.octave;
    this.octave.textContent = `${oct > 0 ? '+' : ''}${oct}`;
    this.arp.classList.toggle('on', this.instrument.arpOn);
    this.arp.title = this.instrument.arpOn ? 'Arp on (Caps Lock)' : 'Arp off (Caps Lock)';
    const base = this.base();
    const held = this.instrument.held();
    const sounding = this.instrument.sounding;
    for (const { offset, el } of this.keys) {
      const midi = base + offset;
      el.classList.toggle('down', held.has(midi));
      el.classList.toggle('sound', sounding === midi);
    }
  }
}
