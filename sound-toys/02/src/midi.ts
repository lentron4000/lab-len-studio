// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import type { Control } from './controls';
import type { Instrument } from './instrument';

/**
 * A MIDI controller: its keys play the synth (with their velocity), its sustain pedal is Hold, and its
 * knobs, faders and pads move the drawer's controls, as mapped. Map mode remaps them: choose a control,
 * then move a knob or hit a pad. The map is kept on this device.
 *
 * A source is `cc:<channel>:<number>` or `note:<channel>:<number>`, channels 1 to 16.
 */
export type Source = `${'cc' | 'note'}:${number}:${number}`;
type MidiMap = Partial<Record<Source, string>>;

/**
 * As for Sound Toy 01, an Akai MPK mini's factory layout: knobs 1–8 on CC 70–77, and pads bank A on notes
 * 36–43 on channel 10. Another controller, or one set up differently, maps its own with Map.
 */
const DEFAULTS: MidiMap = {
  'cc:1:70': 'cutoff',
  'cc:1:71': 'res',
  'cc:1:72': 'env',
  'cc:1:73': 'decay',
  'cc:1:74': 'glide',
  'cc:1:75': 'delay',
  'cc:1:76': 'reverb',
  'cc:1:77': 'volume',
  'note:10:36': 'arp',
  'note:10:37': 'hold',
  'note:10:38': 'pattern',
  'note:10:39': 'rate',
  'note:10:40': 'go',
  'note:10:41': 'light',
  'note:10:42': 'lightning',
  'note:10:43': 'reverse',
};

const STORE = 'lab.sound-toys-02.midi';
const SUSTAIN = 64;

/** A source in a few characters: CC 70, or N 36 · 10 (a note, with its channel). */
export const describe = (s: string): string => {
  const [kind, ch, n] = s.split(':');
  return kind === 'cc' ? `CC ${n}${ch === '1' ? '' : ` · ${ch}`}` : `N ${n} · ${ch}`;
};

export class Midi {
  private map: MidiMap;
  /** Map mode, and the control waiting for a knob or pad. */
  learning = false;
  target: string | null = null;
  /** In words: connected to what, or why not. */
  status = 'Not connected';
  connected = false;
  /** Each CC's last value, to press a mapped button once as it goes past halfway. */
  private last = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  /** Whether MIDI has been allowed here before (so it connects again on its own). */
  private allowed = false;

  constructor(
    private readonly controls: Control[],
    private readonly instrument: Instrument,
  ) {
    this.map = this.load();
    this.allowed = this.remembered();
    // Connected before (and allowed): connect again without asking.
    if (this.allowed) void this.connect();
  }

  listen(fn: () => void): void {
    this.listeners.add(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }

  async connect(): Promise<void> {
    if (!('requestMIDIAccess' in navigator)) {
      this.status = 'This browser has no Web MIDI: try Chrome or Edge.';
      this.changed();
      return;
    }
    try {
      const access = await navigator.requestMIDIAccess();
      const bind = () => {
        const names: string[] = [];
        access.inputs.forEach((input) => {
          input.onmidimessage = (e) => e.data && this.message(e.data);
          if (input.state === 'connected') names.push(input.name ?? 'MIDI input');
        });
        this.connected = names.length > 0;
        this.status = names.length ? names.join(', ') : 'No controller found: plug one in.';
        this.changed();
      };
      access.onstatechange = bind;
      bind();
      this.allowed = true;
      this.save();
    } catch {
      this.status = 'MIDI wasn’t allowed.';
      this.changed();
    }
  }

  /** The sources mapped to a control. */
  sourcesOf(id: string): string[] {
    return (Object.keys(this.map) as Source[]).filter((s) => this.map[s] === id);
  }

  setLearning(on: boolean): void {
    this.learning = on;
    this.target = null;
    this.changed();
  }

  /** In Map mode: the control the next knob or pad goes to (choosing it again, or another, moves on). */
  pick(id: string): void {
    this.target = this.target === id ? null : id;
    this.changed();
  }

  /** Unmaps a control. */
  clear(id: string): void {
    for (const s of this.sourcesOf(id)) delete this.map[s as Source];
    this.save();
    this.changed();
  }

  reset(): void {
    this.map = { ...DEFAULTS };
    this.save();
    this.changed();
  }

  private message(data: Uint8Array): void {
    const [status, a = 0, b = 0] = data;
    if (status >= 0xf0) return; // clock and the like
    const type = status & 0xf0;
    const ch = (status & 0x0f) + 1;
    const on = type === 0x90 && b > 0;
    const off = type === 0x80 || (type === 0x90 && b === 0);
    const cc = type === 0xb0;
    if (!on && !off && !cc) return;
    const source: Source = `${cc ? 'cc' : 'note'}:${ch}:${a}`;

    // Map mode, a control chosen: this knob or pad is now its (and only its).
    if (this.learning && this.target && (cc || on)) {
      for (const s of this.sourcesOf(this.target)) delete this.map[s as Source];
      this.map[source] = this.target;
      this.target = null;
      this.save();
      this.changed();
      return;
    }

    const control = this.controls.find((c) => c.id === this.map[source]);
    if (cc) {
      const before = this.last.get(source) ?? 0;
      this.last.set(source, b);
      if (control) {
        if (control.kind === 'range') control.set?.(b / 127);
        else if (b >= 64 && before < 64) control.press?.();
        this.changed();
      } else if (a === SUSTAIN) this.instrument.setHold(b >= 64);
      return;
    }
    if (control) {
      if (on) {
        if (control.kind === 'range') control.set?.(b / 127);
        else control.press?.();
        this.changed();
      }
      return;
    }
    // A key: the synth.
    const id = `m${ch}:${a}`;
    if (on) this.instrument.noteDown(id, a, b);
    else this.instrument.noteUp(id);
  }

  private load(): MidiMap {
    try {
      const saved = localStorage.getItem(STORE);
      if (saved) return (JSON.parse(saved) as { map: MidiMap }).map ?? { ...DEFAULTS };
    } catch {
      // (No storage: the defaults.)
    }
    return { ...DEFAULTS };
  }

  private save(): void {
    try {
      localStorage.setItem(STORE, JSON.stringify({ map: this.map, connect: this.allowed }));
    } catch {
      // (No storage: kept until the page is left.)
    }
  }

  private remembered(): boolean {
    try {
      return Boolean((JSON.parse(localStorage.getItem(STORE) ?? '{}') as { connect?: boolean }).connect);
    } catch {
      return false;
    }
  }
}
