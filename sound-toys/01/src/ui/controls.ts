// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT. If you use or adapt this, credit "Sound Toy by Lenny Ford (len.studio)".
import type { AudioDevice, AudioEngine, AudioEngineListener, FileState } from '../audio/audio-engine';
import type { SourceMode, Transport } from '../audio/transport';
import { byId, isShortcut, paintRange, radios } from '../lib/dom';
import { DIVISIONS, divisionSeconds } from '../sim/divisions';
import type { Look } from '../render/renderer';
import { PHYSICS_MODES, type PhysicsModeId } from '../sim/physics-modes';
import { DEPTH_MAX, type Simulation } from '../sim/simulation';

/** Share of the Depth slider for the ordinary range (0–1); the rest reaches into vapor (to DEPTH_MAX). */
const DEPTH_KNEE = 0.75;

/** Depth slider (0–1000) → depth. The first three quarters feel as they always did. */
function depthFromSlider(value: number): number {
  const t = value / 1000;
  return t <= DEPTH_KNEE ? t / DEPTH_KNEE : 1 + ((t - DEPTH_KNEE) / (1 - DEPTH_KNEE)) * (DEPTH_MAX - 1);
}

/** What the panel needs from the app. */
/** If the controls haven't been opened this long after starting, the Controls button pulses for attention. */
const BECKON_MS = 10_000;

export interface ControlHost {
  readonly sim: Simulation;
  readonly transport: Transport;
  readonly audio: AudioEngine;
  pulseOn: 'kick' | 'beat';
  /** `played`: by the performer (lands at once, no wind-up). */
  fire(strength: number, played?: boolean): void;
  setLook(look: Look): void;
  /** Controls hidden: clear the screen for projection. */
  setBare(on: boolean): void;
  relayout(): void;
}

/** Panel elements the audio engine reports into (file name, play state, live input status, devices). */
export function createAudioListener(): AudioEngineListener {
  const fileInput = byId('file', HTMLInputElement);
  const playBtn = byId('play', HTMLButtonElement);
  const fileName = byId('fname');
  const deviceSelect = byId('device', HTMLSelectElement);
  const liveStatus = byId('live-status');
  return {
    fileState(state: FileState) {
      if (state.message) fileName.textContent = state.message;
      playBtn.disabled = !state.canPlay;
      playBtn.textContent = state.playing ? 'Pause' : 'Play';
    },
    liveStatus(message: string) {
      liveStatus.textContent = message;
    },
    devices(list: AudioDevice[], current: string) {
      deviceSelect.replaceChildren(...list.map((d) => new Option(d.label, d.id, false, d.id === current)));
      deviceSelect.disabled = list.length === 0;
    },
    requestFile() {
      fileInput.click();
    },
  };
}

/**
 * Binds the control panel to the app. Returns `refreshTempoLabels`, which re-renders the
 * spin and orbit lengths (they're shown in seconds, so they change with the tempo).
 */
export function bindControls(host: ControlHost): {
  refreshTempoLabels: () => void;
  setPanel: (open: boolean, focus?: boolean, bare?: boolean) => void;
} {
  const { sim, transport, audio } = host;
  const panel = byId('panel');

  const onInput = (id: string, fn: (el: HTMLInputElement) => void): HTMLInputElement => {
    const el = byId(id, HTMLInputElement);
    const run = (): void => {
      fn(el);
      paintRange(el);
    };
    el.addEventListener('input', run);
    run();
    return el;
  };
  const onRadio = (name: string, fn: (value: string) => void): void => {
    for (const r of radios(name)) {
      r.addEventListener('change', () => {
        if (r.checked) fn(r.value);
      });
    }
  };

  // ---- Scene
  onInput('state', (el) => {
    sim.stateTarget = Number(el.value) / 1000;
  });
  sim.state = sim.stateTarget;

  onRadio('shape', (v) => {
    sim.shapeTarget = v === 'globe' ? 1 : 0;
    // A globe standing still looks like a disc: set it turning, at the slowest spin.
    if (v === 'globe' && spin.value === '0') {
      spin.value = '1';
      paintRange(spin);
      refreshTempoLabels();
    }
    host.relayout();
  });
  // Open on whichever shape is checked (the disc), already formed: no morph from the disc.
  sim.shapeTarget = radios('shape').find((r) => r.checked)?.value === 'globe' ? 1 : 0;
  sim.snapShape();
  onRadio('night', (v) => {
    host.setLook(v as Look);
  });

  onRadio('mode', (v) => {
    sim.mode = PHYSICS_MODES[v as PhysicsModeId];
  });
  // Attract and Repel: the moon's pull, toggles on top of the physics, at most one at a time. They sit
  // with the moon's Off and On, and only work while it's on (see moonRows).
  const poles = Array.from(document.querySelectorAll<HTMLInputElement>('input[name="pole"]'));
  const setPole = (): void => {
    const on = poles.find((p) => p.checked)?.value;
    sim.pole = on === 'attract' ? 1 : on === 'repel' ? -1 : 0;
  };
  for (const box of poles) {
    box.addEventListener('change', () => {
      if (box.checked) for (const other of poles) if (other !== box) other.checked = false;
      setPole();
    });
  }

  const spin = byId('spin', HTMLInputElement);
  const spinOut = byId('spin-out');
  const orbit = byId('orbit', HTMLInputElement);
  const orbitOut = byId('orbit-out');
  const describeDivision = (input: HTMLInputElement, out: HTMLElement, noun: string): number => {
    const d = DIVISIONS[Number(input.value)];
    out.textContent = d.bars ? `${d.label} · ${divisionSeconds(d.bars, sim.bpm).toFixed(1)} s` : 'Stopped';
    input.setAttribute('aria-valuetext', d.bars ? `One ${noun} per ${d.label}` : 'Stopped');
    return d.bars;
  };
  const refreshTempoLabels = (): void => {
    sim.spinBars = describeDivision(spin, spinOut, 'revolution');
    sim.moon.bars = describeDivision(orbit, orbitOut, 'orbit');
  };
  onInput('spin', refreshTempoLabels);
  onInput('orbit', refreshTempoLabels);

  const orbitRow = byId('orbit-row');
  const forceRow = byId('force-row');
  // The moon's own controls stay in place, greyed out (still usable) while it's off; its pull, Attract
  // and Repel, is disabled then (and let go of, if it was on).
  const moonRows = (): void => {
    orbitRow.classList.toggle('off', !sim.moon.enabled);
    forceRow.classList.toggle('off', !sim.moon.enabled);
    for (const box of poles) {
      box.disabled = !sim.moon.enabled;
      if (box.disabled) box.checked = false;
    }
    setPole();
  };
  onRadio('moon', (v) => {
    sim.moon.enabled = v === 'on';
    moonRows();
  });
  moonRows();
  const forceOut = byId('force-out');
  onInput('mforce', (el) => {
    sim.moon.force = Number(el.value) / 100;
    forceOut.textContent = `${sim.moon.force.toFixed(1)}×`;
  });

  // ---- Audio source
  const fileRow = byId('file-row');
  const liveRow = byId('live-row');
  const fileInput = byId('file', HTMLInputElement);
  const playBtn = byId('play', HTMLButtonElement);
  const deviceSelect = byId('device', HTMLSelectElement);

  // Play (a Show key): the demo on, as choosing it here would, or, if it's on, the source off. It shows
  // whether the demo's playing, whichever way it was chosen.
  const demoBtn = byId('demo-play', HTMLButtonElement);
  const demoLabel = demoBtn.querySelector<HTMLElement>('.demo-label')!;
  const source = (value: string): HTMLInputElement => radios('pulse').find((r) => r.value === value)!;
  const showDemo = (on: boolean): void => {
    demoBtn.setAttribute('aria-pressed', String(on));
    demoLabel.textContent = on ? '■ Stop' : '▶ Play';
  };
  demoBtn.addEventListener('click', () => {
    const r = source(source('demo').checked ? 'off' : 'demo');
    r.checked = true;
    r.dispatchEvent(new Event('change', { bubbles: true }));
  });
  // Space (or P). (Not while a button, field or menu has the keys: Space is theirs.)
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    const theirs = t instanceof HTMLButtonElement || t instanceof HTMLInputElement || t instanceof HTMLSelectElement;
    if (e.code === 'Space' && !theirs && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      demoBtn.click();
    } else if (isShortcut(e, 'p')) demoBtn.click();
  });

  onRadio('pulse', (v) => {
    const mode = v as SourceMode;
    fileRow.hidden = mode !== 'file';
    liveRow.hidden = mode !== 'live';
    showDemo(mode === 'demo');
    void audio.setMode(mode);
    host.relayout();
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) void audio.loadFile(file);
  });
  playBtn.addEventListener('click', () => void audio.togglePlay());
  deviceSelect.addEventListener('change', () => void audio.selectDevice(deviceSelect.value));

  // ---- Tempo and pulse
  byId('tap').addEventListener('click', () => {
    transport.tap();
  });
  byId('tempo-half').addEventListener('click', () => {
    transport.halve();
  });
  byId('tempo-double').addEventListener('click', () => {
    transport.double();
  });
  byId('tempo-auto').addEventListener('click', () => {
    transport.auto(audio.mode);
  });
  onRadio('pulseon', (v) => {
    host.pulseOn = v === 'beat' ? 'beat' : 'kick';
  });
  byId('kick').addEventListener('click', () => {
    host.fire(1, true);
  });
  onInput('depth', (el) => {
    sim.depth = depthFromSlider(Number(el.value));
  });
  onInput('intensity', (el) => {
    sim.summoning.knob = Number(el.value) / 1000;
  });

  // ---- Panel visibility and shortcuts
  const hideBtn = byId('hide-ctl', HTMLButtonElement);
  const showBtn = byId('show-ctl', HTMLButtonElement);
  /** `bare` (the default when closing) also clears the header and cursor, for projection. */
  const setPanel = (open: boolean, focus = true, bare = !open): void => {
    if (open) {
      // Found them: no more beckoning.
      window.clearTimeout(beckonTimer);
      showBtn.classList.remove('beckon');
    }
    panel.hidden = !open;
    hideBtn.hidden = !open;
    showBtn.hidden = open;
    if (focus) (open ? hideBtn : showBtn).focus({ preventScroll: true });
    host.setBare(bare);
    host.relayout();
  };
  // Not opened within BECKON_MS of starting: the Controls button pulses (pointer moving or not) until it is.
  const beckonTimer = window.setTimeout(() => {
    if (panel.hidden) showBtn.classList.add('beckon');
  }, BECKON_MS);
  hideBtn.addEventListener('click', () => {
    setPanel(false);
  });
  showBtn.addEventListener('click', () => {
    setPanel(true);
  });
  window.addEventListener('keydown', (e) => {
    if (isShortcut(e, 'h')) setPanel(panel.hidden);
    else if (isShortcut(e, 'n')) host.setLook(nextLook());
    else if (isShortcut(e, 't')) {
      transport.tap();
    }
  });

  refreshTempoLabels();

  /** N cycles through the looks on offer (the shown radios), from whichever is checked. */
  function nextLook(): Look {
    const looks = radios('night').filter((r) => !r.closest('label')?.hidden);
    const i = looks.findIndex((r) => r.checked);
    return looks[(i + 1) % looks.length].value as Look;
  }

  return { refreshTempoLabels, setPanel };
}
