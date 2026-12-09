// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import type { DrumMachine } from './drum-machine';
import { VOICES, VOICE_NAMES } from './engine/drums';
import { STEPS } from './engine/sequencer';
import { C3, nameOf, type Instrument } from './instrument';
import { PRESETS, WAVES } from './synth';
import { RATES } from './arp';

/**
 * The computer keyboard as a keybed, laid out as Ableton lays it: A to K a white-key octave from C, with
 * the sharps on the row above (W E, T Y U), running on to F on the apostrophe. Z and X shift the octave,
 * C and V the velocity. Caps Lock turns the arpeggiator (on to begin with) off and on, Q steps its pattern and I
 * its rate, Tab is Hold, and ` is Transpose (a key moves the held pattern to start there). Comma and full stop step through the sounds. With Shift held, the letters go
 * back to the tunnel.
 *
 * On screen, a slim strip of keys along the bottom: they light as they're held, and glow as they sound.
 * Tap or click them to play too. Above them, the arp and Hold, each lit while it's on (click to turn it on or off).
 *
 * M (or the Synth and Drums icons, left of the keys) switches to the drums: the keys become the
 * sequencer's sixteen steps for the drum chosen just above them (click a step to turn it on or off, or drag along the row to paint several); A to H play the drums, choosing
 * each, and comma and full stop step through them. On the right, either way, the waveform.
 */

/** In drum mode, the keys that play the drums, in order. */
const PADS = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH'];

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
  private readonly hold: HTMLButtonElement;
  private readonly transpose: HTMLButtonElement;
  private readonly division: HTMLElement;
  private readonly rates: HTMLButtonElement[] = [];
  private readonly presets: HTMLButtonElement[] = [];
  private readonly synthLamp: HTMLButtonElement;
  private readonly drumsLamp: HTMLButtonElement;
  private readonly clear: HTMLButtonElement;
  private readonly row: HTMLElement;
  private readonly stepRow: HTMLElement;
  private readonly steps: HTMLButtonElement[] = [];
  private readonly soundList: HTMLElement;
  private readonly voiceList: HTMLElement;
  private readonly voices: HTMLButtonElement[] = [];
  private readonly waves: HTMLButtonElement[] = [];
  private readonly octaveLegend: HTMLElement;
  private readonly under: HTMLElement;
  private readonly room: HTMLElement;
  private readonly octave: HTMLElement;
  private readonly fx: { id: string; el: HTMLElement }[] = [];
  /** Caps Lock as last seen (Hold follows it when it changes; a MIDI pedal can hold too). */
  private caps: boolean | null = null;

  constructor(
    parent: HTMLElement,
    private readonly instrument: Instrument,
    private readonly drums: DrumMachine,
    /** Says a change (the sound, the octave, the arp…) for a moment. */
    private readonly say: (text: string) => void,
  ) {
    this.root = document.createElement('div');
    this.root.id = 'keybed';
    const row = document.createElement('div');
    row.className = 'keys';
    row.setAttribute('aria-hidden', 'true');
    this.row = row;
    const lamp = (text: string, title: string, action: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lamp';
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', () => {
        b.blur(); // (so Space goes on starting and stopping)
        action();
      });
      return b;
    };
    // Synth or drums: two icons just left of the keys, stacked.
    const icon = (svg: string, label: string, action: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mode-icon';
      b.innerHTML = svg;
      b.title = `${label} (M)`;
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => {
        b.blur();
        action();
      });
      return b;
    };
    // (A keyboard: three white keys, two black; a drum machine: four pads.)
    this.synthLamp = icon(
      '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="3.5" width="13" height="9" rx="1.5" fill="none" stroke="currentColor"/><path d="M6 3.5v9M10 3.5v9" stroke="currentColor"/><rect x="4.5" y="3.5" width="3" height="5" rx="0.5" fill="currentColor"/><rect x="8.5" y="3.5" width="3" height="5" rx="0.5" fill="currentColor"/></svg>',
      'Synth',
      () => this.setDrumMode(false),
    );
    this.drumsLamp = icon(
      '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1" fill="none" stroke="currentColor"/><rect x="9" y="2" width="5" height="5" rx="1" fill="currentColor"/><rect x="2" y="9" width="5" height="5" rx="1" fill="currentColor"/><rect x="9" y="9" width="5" height="5" rx="1" fill="none" stroke="currentColor"/></svg>',
      'Drums',
      () => this.setDrumMode(true),
    );
    this.arp = document.createElement('button');
    this.arp.type = 'button';
    this.arp.className = 'lamp';
    this.arp.textContent = 'Arp';
    this.arp.addEventListener('click', () => {
      this.arp.blur(); // (so Space goes on starting and stopping)
      this.instrument.toggleArp();
      this.sayArp();
    });
    this.hold = document.createElement('button');
    this.hold.type = 'button';
    this.hold.className = 'lamp';
    this.hold.textContent = 'Hold';
    this.hold.addEventListener('click', () => {
      this.hold.blur();
      this.instrument.setHold(!this.instrument.hold);
      this.say(this.instrument.hold ? 'Hold · on' : 'Hold · off');
    });
    this.transpose = document.createElement('button');
    this.transpose.type = 'button';
    this.transpose.className = 'lamp';
    this.transpose.textContent = 'Transpose';
    this.transpose.addEventListener('click', () => {
      this.transpose.blur();
      this.toggleTranspose();
    });
    // Top right, beside the arp: its time divisions, all of them, the one it's on lit (click one; I steps).
    this.division = document.createElement('span');
    this.division.className = 'divisions';
    this.division.title = 'Time division (I)';
    const divisionName = document.createElement('span');
    divisionName.className = 'name';
    divisionName.textContent = 'Division:';
    this.division.append(divisionName);
    RATES.forEach((rate, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'division';
      b.textContent = rate.name;
      b.addEventListener('click', () => {
        b.blur();
        this.instrument.setRate(i);
        this.say(`Arp · ${this.instrument.rateName}`);
      });
      this.rates.push(b);
      this.division.append(b);
    });
    // Drum mode, top right: clears the drum showing.
    this.clear = document.createElement('button');
    this.clear.type = 'button';
    this.clear.className = 'division clear';
    this.clear.textContent = 'Clear';
    this.clear.addEventListener('click', () => {
      this.clear.blur();
      this.drums.clear();
      this.say(`${this.drums.voiceName} · cleared`);
    });
    const lamps = document.createElement('div');
    lamps.className = 'lamps';
    const modes = document.createElement('div');
    modes.className = 'modes';
    modes.append(this.synthLamp, this.drumsLamp);
    // Drum mode, in the arp's place: the drums, the one whose steps show lit (click one, or play A to H).
    this.voiceList = document.createElement('span');
    this.voiceList.className = 'voices';
    VOICES.forEach((v, i) => {
      const b = lamp(VOICE_NAMES[v], `${VOICE_NAMES[v]} (${PADS[i].slice(3)})`, () => this.drums.pad(v));
      this.voiceList.append(b);
      this.voices.push(b);
    });
    lamps.append(this.arp, this.hold, this.transpose, this.voiceList, this.division, this.clear);
    // Drum mode: the sixteen steps, in fours.
    this.stepRow = document.createElement('div');
    this.stepRow.className = 'steps';
    for (let i = 0; i < STEPS; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'step-key';
      b.textContent = `${i + 1}`;
      b.setAttribute('aria-label', `Step ${i + 1}`);
      b.dataset.step = `${i}`;
      this.stepRow.append(b);
      this.steps.push(b);
    }
    // Press a step to flip it, then drag (or swipe) along the row to paint the rest the same way.
    let paint: boolean | null = null;
    let last = 0;
    const stepUnder = (e: PointerEvent): number | null => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const s = el instanceof HTMLElement ? el.closest<HTMLElement>('.step-key')?.dataset.step : undefined;
      return s === undefined ? null : Number(s);
    };
    this.stepRow.addEventListener('pointerdown', (e) => {
      const i = stepUnder(e);
      if (i === null) return;
      e.preventDefault();
      paint = !this.drums.steps()[i];
      this.drums.setStep(i, paint);
      last = i;
      this.stepRow.setPointerCapture(e.pointerId);
    });
    this.stepRow.addEventListener('pointermove', (e) => {
      if (paint === null) return;
      const i = stepUnder(e);
      if (i === null) return;
      // Fill any steps a quick drag skipped over.
      for (let j = Math.min(i, last); j <= Math.max(i, last); j++) this.drums.setStep(j, paint);
      last = i;
    });
    const stop = () => (paint = null);
    this.stepRow.addEventListener('pointerup', stop);
    this.stepRow.addEventListener('pointercancel', stop);
    this.root.append(lamps, row, this.stepRow, modes);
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

    // Under the keys: on the left, the octave (Z down, X up); on the right, the delay and the reverb (below).
    // Under the sounds, on the left: the note length (← and →), 0 to 10. Each between its keys, each
    // clickable.
    const room = document.createElement('div');
    room.id = 'room';
    room.className = 'legend';
    const stepper = (letter: string, label: string, action: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'step';
      b.innerHTML = `<kbd>${letter}</kbd>`;
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => {
        b.blur();
        action();
      });
      return b;
    };
    this.octave = document.createElement('span');
    this.octave.className = 'value';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = 'Octave';
    const oct = document.createElement('span');
    oct.className = 'pair';
    oct.append(
      stepper('Z', 'Octave down', () => this.stepOctave(-1)),
      name,
      this.octave,
      stepper('X', 'Octave up', () => this.stepOctave(1)),
    );
    this.octaveLegend = oct;
    const under = document.createElement('div');
    under.className = 'legend under';
    under.append(oct);
    this.root.append(under);
    this.under = under;
    for (const [id, label, down, up] of [['length', 'Note Length', '←', '→']] as const) {
      const group = document.createElement('span');
      group.className = 'pair';
      const value = document.createElement('span');
      value.className = 'value';
      const n = document.createElement('span');
      n.className = 'name';
      n.textContent = label;
      group.append(
        stepper(down, `${label} down`, () => this.stepFx(id, -1)),
        n,
        value,
        stepper(up, `${label} up`, () => this.stepFx(id, 1)),
      );
      room.append(group);
      this.fx.push({ id, el: value });
    }
    this.room = room;

    // Under the keys, on the right: the delay ([ and ]) and the reverb (− and =), 0 to 10, as the octave.
    const fx = document.createElement('div');
    fx.id = 'fx';
    for (const [id, label, down, up] of [
      ['delay', 'Delay', '[', ']'],
      ['reverb', 'Reverb', '−', '='],
    ] as const) {
      const group = document.createElement('span');
      group.className = 'pair';
      const value = document.createElement('span');
      value.className = 'value';
      const n = document.createElement('span');
      n.className = 'name';
      n.textContent = label;
      group.append(
        stepper(down, `${label} down (${down})`, () => this.stepFx(id, -1)),
        n,
        value,
        stepper(up, `${label} up (${up})`, () => this.stepFx(id, 1)),
      );
      fx.append(group);
      this.fx.push({ id, el: value });
    }
    this.under.append(fx);

    // Left, centred: the sounds, the one playing lit (click one, or step with comma and full stop).
    const sounds = document.createElement('div');
    sounds.id = 'presets';
    sounds.className = 'side';
    PRESETS.forEach((preset, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lamp';
      b.textContent = preset.name;
      b.addEventListener('click', () => {
        b.blur();
        this.instrument.setPreset(i);
      });
      sounds.append(b);
      this.presets.push(b);
    });
    sounds.append(this.room);
    parent.appendChild(sounds);
    this.soundList = sounds;


    // Right, centred: the waveform (1 2 3), the tunnel's shape with it.
    const waves = document.createElement('div');
    waves.id = 'waves';
    waves.className = 'side';
    WAVES.forEach((wave, i) => {
      const b = lamp(wave.name, `${wave.name} (${i + 1})`, () => this.instrument.setWave(i));
      waves.append(b);
      this.waves.push(b);
    });
    parent.appendChild(waves);
    drums.listen(() => this.render());
    instrument.listen(() => this.render());
    this.render();
  }

  /** A key down: true if it was the keybed's. */
  down(e: KeyboardEvent): boolean {
    this.followCaps(e);
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
    const ins = this.instrument;
    if (e.code === 'KeyM') {
      this.setDrumMode(!ins.drumMode);
      return true;
    }
    if (ins.drumMode) {
      const pad = PADS.indexOf(e.code);
      if (pad >= 0) {
        this.drums.pad(VOICES[pad]);
        return true;
      }
      if (e.code === 'Comma' || e.code === 'Period') {
        this.drums.stepVoice(e.code === 'Period' ? 1 : -1);
        this.say(this.drums.voiceName);
        return true;
      }
      // (The other letters rest; the rest, the room and so on, as ever.)
      if (NOTES[e.code] !== undefined || ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'Tab', 'Backquote', 'KeyQ', 'KeyI'].includes(e.code)) {
        if (e.code === 'Tab') e.preventDefault();
        return true;
      }
    }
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
      case 'ArrowLeft':
      case 'ArrowRight':
        if ((e.target as HTMLElement).matches?.('input')) return false;
        e.preventDefault();
        this.stepFx('length', e.code === 'ArrowRight' ? 1 : -1);
        return true;
      case 'BracketLeft':
      case 'BracketRight':
        this.stepFx('delay', e.code === 'BracketRight' ? 1 : -1);
        return true;
      case 'Minus':
      case 'Equal':
        this.stepFx('reverb', e.code === 'Equal' ? 1 : -1);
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
      case 'Backquote':
        this.toggleTranspose();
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

  /**
   * Caps Lock turns the arp on and off. (The page sees Caps Lock only as keys go down, and only whether it's
   * on: each change it sees flips the arp. Any other key first only notes it, so the light may be either way.)
   */
  private followCaps(e: KeyboardEvent): void {
    const on = e.getModifierState?.('CapsLock') ?? false;
    const before = this.caps;
    this.caps = on;
    if (on === before) return;
    // (Another key first only notes it; Caps Lock itself flips it, even as the first key.)
    if (before === null && e.code !== 'CapsLock') return;
    this.instrument.toggleArp();
    this.sayArp();
  }

  private setDrumMode(on: boolean): void {
    this.instrument.setDrumMode(on);
    this.say(on ? `Drums · ${this.drums.voiceName}` : `Synth · ${this.instrument.sound.name}`);
  }

  private stepOctave(by: number): void {
    const ins = this.instrument;
    ins.stepOctave(by);
    this.say(`Octave ${ins.octave > 0 ? '+' : ''}${ins.octave} · ${nameOf(this.base())}`);
  }

  /** The length, the delay or the reverb a tenth up or down. */
  private stepFx(id: 'length' | 'delay' | 'reverb', by: number): void {
    const ins = this.instrument;
    ins.setParam(id, Math.round(ins.param(id) * 10 + by) / 10);
    const name = { length: 'Note Length', delay: 'Delay', reverb: 'Reverb' }[id];
    this.say(`${name} ${Math.round(ins.param(id) * 10)}`);
  }

  private toggleTranspose(): void {
    const ins = this.instrument;
    ins.setTranspose(!ins.transpose);
    this.say(
      !ins.transpose
        ? 'Transpose · off'
        : ins.root === null
          ? 'Transpose · on: play a pattern'
          : `Transpose · on: play a key to move ${nameOf(ins.root)} there`,
    );
  }

  private sayArp(): void {
    const ins = this.instrument;
    this.say(ins.arpOn ? `Arp · ${ins.modeName} ${ins.rateName}` : 'Arp · off');
  }

  private render(): void {
    const drumMode = this.instrument.drumMode;
    this.synthLamp.classList.toggle('on', !drumMode);
    this.drumsLamp.classList.toggle('on', drumMode);
    for (const el of [this.arp, this.hold, this.transpose, this.division, this.row, this.soundList, this.octaveLegend])
      el.hidden = drumMode;
    for (const el of [this.clear, this.stepRow, this.voiceList]) el.hidden = !drumMode;
    this.waves.forEach((b, i) => b.classList.toggle('on', i === this.instrument.waveIndex));
    if (drumMode) {
      const steps = this.drums.steps();
      this.steps.forEach((b, i) => {
        b.classList.toggle('on', steps[i]);
        b.classList.toggle('now', this.drums.step === i);
        b.classList.toggle('busy', !steps[i] && this.drums.busy(i));
      });
      this.voices.forEach((b, i) => b.classList.toggle('on', VOICES[i] === this.drums.voice));
    }
    const oct = this.instrument.octave;
    this.octave.textContent = `${oct > 0 ? '+' : ''}${oct}`;
    for (const { id, el } of this.fx) el.textContent = `${Math.round(this.instrument.param(id) * 10)}`;
    this.arp.classList.toggle('on', this.instrument.arpOn);
    this.arp.title = this.instrument.arpOn ? 'Arp on (Caps Lock)' : 'Arp off (Caps Lock)';
    this.hold.classList.toggle('on', this.instrument.hold);
    this.transpose.classList.toggle('on', this.instrument.transpose);
    this.transpose.title = this.instrument.transpose ? 'Transpose on (`)' : 'Transpose off (`)';
    this.presets.forEach((b, i) => b.classList.toggle('on', i === this.instrument.presetIndex));
    this.rates.forEach((b, i) => b.classList.toggle('on', i === this.instrument.rate));
    this.division.classList.toggle('arp-on', this.instrument.arpOn);
    const root = this.instrument.transpose ? this.instrument.root : null;
    this.hold.title = this.instrument.hold ? 'Hold on (Tab)' : 'Hold off (Tab)';
    const base = this.base();
    const held = this.instrument.held();
    const sounding = this.instrument.sounding;
    for (const { offset, el } of this.keys) {
      const midi = base + offset;
      el.classList.toggle('down', held.has(midi));
      el.classList.toggle('sound', sounding === midi);
      el.classList.toggle('root', root === midi);
    }
  }
}
