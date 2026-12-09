// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.

/**
 * A drum kit, all synthesised (nothing to load), made to sit in ambient music rather than punch through it:
 * soft fronts (no hard clicks), round low tones, hats of filtered air rather than metal, and every voice
 * sent a little into the delay and the reverb (some more than others: SPACE), so the kit lives in the same
 * room as the synth. Kick, snare, clap, closed and open hats, and a stab (a soft minor-seventh chord).
 * Each hit is scheduled on the audio clock at a time given, so a sequencer can play it ahead, in time.
 *
 * Part of the audio engine: it knows nothing of the page, only an audio context and where to play into
 * (dry, and the sends to a delay and a reverb).
 */

export const VOICES = ['kick', 'snare', 'clap', 'closed', 'open', 'stab'] as const;
export type Voice = (typeof VOICES)[number];
export const VOICE_NAMES: Record<Voice, string> = {
  kick: 'Kick',
  snare: 'Snare',
  clap: 'Clap',
  closed: 'Closed hat',
  open: 'Open hat',
  stab: 'Stab',
};

export interface DrumOutputs {
  dry: AudioNode;
  delay?: AudioNode;
  reverb?: AudioNode;
}

/** The stab's chord, in semitones from its root: a minor seventh. */
const CHORD = [0, 3, 7, 10];
/**
 * How much of each voice goes into the room (the delay and the reverb, as they're set): the kick barely (it
 * would muddy the low end), the snare, clap and hats well in, the stab most.
 */
const SPACE: Record<Voice, number> = { kick: 0.08, snare: 0.5, clap: 0.6, closed: 0.35, open: 0.5, stab: 1 };

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export class Drums {
  private readonly out: GainNode;
  private readonly delaySend: GainNode;
  private readonly reverbSend: GainNode;
  /** Each voice's way into the room, at its SPACE. */
  private readonly space: Record<Voice, GainNode>;
  private readonly noise: AudioBuffer;
  /** The open hat ringing, so a closed one can cut it short (as on a drum machine). */
  private ringing: GainNode | null = null;
  /** The stab's waveform, and its root note. */
  wave: OscillatorType = 'sine';
  root = 60;

  constructor(
    private readonly ctx: AudioContext,
    outputs: DrumOutputs,
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = 0.8;
    this.out.connect(outputs.dry);
    this.delaySend = ctx.createGain();
    this.reverbSend = ctx.createGain();
    if (outputs.delay) this.delaySend.connect(outputs.delay);
    if (outputs.reverb) this.reverbSend.connect(outputs.reverb);
    this.space = Object.fromEntries(
      VOICES.map((v) => {
        const g = ctx.createGain();
        g.gain.value = SPACE[v];
        g.connect(this.delaySend);
        g.connect(this.reverbSend);
        return [v, g];
      }),
    ) as Record<Voice, GainNode>;
    // A second of white noise, for the snare, the clap and the hats.
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  /** How much of the kit goes to the delay and the reverb (0 to 1; each voice by its SPACE). */
  sends(delay: number, reverb: number): void {
    const t = this.ctx.currentTime;
    this.delaySend.gain.setTargetAtTime(delay, t, 0.03);
    this.reverbSend.gain.setTargetAtTime(reverb, t, 0.03);
  }

  /** A hit of `voice` at time `t`, `velocity` 0 to 1. */
  play(voice: Voice, t: number, velocity = 1): void {
    switch (voice) {
      case 'kick':
        return this.kick(t, velocity);
      case 'snare':
        return this.snare(t, velocity);
      case 'clap':
        return this.clap(t, velocity);
      case 'closed':
        return this.hat(t, velocity, 0.06);
      case 'open':
        return this.hat(t, velocity, 0.5);
      case 'stab':
        return this.stab(t, velocity);
    }
  }

  /** A gain, starting silent (for an envelope), into the kit's output and, by `voice`'s SPACE, the room. */
  private env(t: number, voice: Voice): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.connect(this.out);
    g.connect(this.space[voice]);
    return g;
  }

  private noiseFrom(t: number, length: number): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.start(t, Math.random() * 0.5);
    src.stop(t + length);
    return src;
  }

  private filter(type: BiquadFilterType, frequency: number, q = 0.7): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  }

  /** A soft, round thump: a sine sliding gently from 90 Hz down to 48 Hz, a rounded front, a warm tail. */
  private kick(t: number, v: number): void {
    const { ctx } = this;
    const body = ctx.createOscillator();
    body.frequency.setValueAtTime(90, t);
    body.frequency.exponentialRampToValueAtTime(48, t + 0.09);
    const g = this.env(t, 'kick');
    g.gain.linearRampToValueAtTime(v, t + 0.006);
    g.gain.setTargetAtTime(0, t + 0.03, 0.16);
    body.connect(g);
    body.start(t);
    body.stop(t + 1.2);
  }

  /** A soft snare, more brush than crack: a low tone and a breath of mid noise, eased in, fading slowly. */
  private snare(t: number, v: number): void {
    const { ctx } = this;
    const tone = ctx.createOscillator();
    tone.frequency.setValueAtTime(200, t);
    tone.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    const tg = this.env(t, 'snare');
    tg.gain.linearRampToValueAtTime(0.3 * v, t + 0.004);
    tg.gain.setTargetAtTime(0, t + 0.01, 0.05);
    tone.connect(tg);
    tone.start(t);
    tone.stop(t + 0.4);

    const ng = this.env(t, 'snare');
    ng.gain.linearRampToValueAtTime(0.45 * v, t + 0.005);
    ng.gain.setTargetAtTime(0, t + 0.015, 0.1);
    this.noiseFrom(t, 0.8)
      .connect(this.filter('bandpass', 1800, 0.6))
      .connect(this.filter('lowpass', 5000))
      .connect(ng);
  }

  /** A clap heard across a room: three soft bursts of filtered noise, then a long tail. */
  private clap(t: number, v: number): void {
    const g = this.env(t, 'clap');
    for (let i = 0; i < 3; i++) {
      const at = t + i * 0.013;
      g.gain.linearRampToValueAtTime(1.2 * v, at + 0.002);
      g.gain.setTargetAtTime(0.15 * v, at + 0.002, 0.004);
    }
    const tail = t + 0.04;
    g.gain.linearRampToValueAtTime(0.9 * v, tail);
    g.gain.setTargetAtTime(0, tail, 0.12);
    this.noiseFrom(t, 0.9)
      .connect(this.filter('bandpass', 1000, 1))
      .connect(this.filter('lowpass', 3500))
      .connect(g);
  }

  /** Hats of air, not metal: noise high up, softened at the very top, short (closed) or breathing on (open). */
  private hat(t: number, v: number, decay: number): void {
    // A closed hat cuts the open one short.
    if (this.ringing) {
      this.ringing.gain.cancelScheduledValues(t);
      this.ringing.gain.setTargetAtTime(0, t, 0.01);
      this.ringing = null;
    }
    const open = decay > 0.2;
    const g = this.env(t, open ? 'open' : 'closed');
    g.gain.linearRampToValueAtTime((open ? 0.16 : 0.28) * v, t + (open ? 0.02 : 0.003));
    g.gain.setTargetAtTime(0, t + 0.005, decay / 3);
    this.noiseFrom(t, decay * 3 + 0.05)
      .connect(this.filter('highpass', 6500))
      .connect(this.filter('lowpass', 11000))
      .connect(g);
    if (open) this.ringing = g;
  }

  /** A soft minor-seventh chord on the stab's waveform, through a low-pass closing slowly, well into the room. */
  private stab(t: number, v: number): void {
    const { ctx } = this;
    const f = this.filter('lowpass', 600, 1);
    f.frequency.setValueAtTime(2500, t);
    f.frequency.setTargetAtTime(400, t, 0.15);
    const g = this.env(t, 'stab');
    g.gain.linearRampToValueAtTime(0.15 * v, t + 0.01);
    g.gain.setTargetAtTime(0, t + 0.08, 0.25);
    f.connect(g);
    for (const n of CHORD) {
      for (const cents of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = this.wave;
        o.frequency.value = hz(this.root + n);
        o.detune.value = cents;
        o.connect(f);
        o.start(t);
        o.stop(t + 1.6);
      }
    }
  }
}
