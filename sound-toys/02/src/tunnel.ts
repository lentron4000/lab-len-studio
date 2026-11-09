// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { BEAT } from './kick';

/**
 * A tunnel: you're inside a cylinder, looking down it to its vanishing point, travelling at a steady speed.
 * Each kick lays a black band round the wall at the vanishing point.
 * The bands grow from nothing there, then widen and speed up as they pass you, as anything does in
 * perspective. A band and the gap behind it are the same length along the tunnel, so on screen each black
 * ring and the light gap beside it span about the same share of their radius.
 *
 * Depths are in tunnel units, ahead of the camera. In true perspective a wall point at depth z is drawn at
 * radius scale/z, which only reaches zero infinitely far away. Here the tunnel is pinched to a point FAR
 * ahead instead, at radius scale·(1/z − 1/FAR), so a kick's band grows from nothing at once. Near you the
 * pinch hardly shows.
 */

/** How far ahead the vanishing point is. */
export const FAR = 6;
/** A band's length along the tunnel. */
export const BAND = 0.3;

/** How far the camera travels in a beat: a band, then a gap as long. */
export const PER_BEAT = BAND * 2;
/** How fast the camera travels, in tunnel units a second. */
export const SPEED = PER_BEAT / BEAT;

/** The radius on screen of a wall point at depth `z`: 0 at the vanishing point, `scale` at depth 1 (nearly). */
export const project = (z: number, scale: number): number => scale * (1 / z - 1 / FAR);

export interface Ring {
  inner: number;
  outer: number;
  /** The depths of its edges: the near one (0 once it reaches you) and the far one. */
  near: number;
  far: number;
  /** Which kick laid it (0 for the first), so a ring keeps its place in any pattern as it travels. */
  n: number;
}

/** How long the tunnel takes to turn round when reversed, in seconds: slowing to a stop, then speeding up the other way. */
export const TURNAROUND = 3;

export class Tunnel {
  /**
   * Each band, nearest first: its near edge, as a distance along the tunnel, and its length (set as it was
   * laid).
   */
  private bands: { s: number; length: number }[] = [];
  /** The kick number of the first band still in `bands`. */
  private first = 0;
  /** Where the camera is along the tunnel, as of time `at`, and how fast it's going (1 forwards, −1 back). */
  private cam = 0;
  private at = 0;
  private velocity = 1;
  /** Which way it's heading: 1 forwards (new rings at the vanishing point), −1 backwards (new rings behind you). */
  direction = 1;
  /**
   * How fast it travels, as a share of full speed, whichever way.
   */
  pace = 1;
  /** The turn round under way: when it began, and the speed it began at. */
  private turn = { start: -Infinity, from: 1 };

  /** Turns the tunnel round at time `t`: it eases to a stop, then runs the other way, over TURNAROUND seconds. */
  reverse(t: number): void {
    this.advance(t);
    this.direction = -this.direction;
    this.turn = { start: t, from: this.velocity };
  }

  /** The speed at time `t` (1 full speed forwards, −1 back): a smooth ease from where the turn began. */
  speedAt(t: number): number {
    const u = Math.min(1, Math.max(0, (t - this.turn.start) / TURNAROUND));
    const ease = u * u * (3 - 2 * u);
    return this.turn.from + (this.direction - this.turn.from) * ease;
  }

  /** Moves the camera on to time `t`. */
  private advance(t: number): void {
    const dt = t - this.at;
    if (dt <= 0) return;
    // In small steps, so the distance follows the ease.
    const steps = Math.max(1, Math.ceil(dt / 0.02));
    for (let i = 0; i < steps; i++) {
      const a = this.at + (dt * i) / steps;
      const b = this.at + (dt * (i + 1)) / steps;
      this.cam += SPEED * this.pace * ((this.speedAt(a) + this.speedAt(b)) / 2) * (b - a);
    }
    this.at = t;
    this.velocity = this.speedAt(t);
  }

  /** The camera's distance along the tunnel at time `t` (now, or a moment ahead). */
  camera(t: number): number {
    return this.cam + SPEED * this.pace * this.velocity * (t - this.at);
  }

  /** Whether it's travelling forwards at time `t` (still, while it slows to turn round). */
  forwards(t: number): boolean {
    return this.speedAt(t) >= 0;
  }

  /** Where new wall is being laid at time `t`: the vanishing point going forwards, just behind you going back. */
  layingAt(t: number): number {
    return this.camera(t) + (this.forwards(t) ? FAR : 0);
  }

  /**
   * A kick at time `t`: a band `length` long (BAND at most; the rest of the beat is gap), at the vanishing
   * point going forwards, or just behind you going backwards.
   */
  kick(t: number, length = BAND): void {
    // A band goes down only once the end being built has moved on a full gap (BAND) past the last band
    // there: while it slows to turn round, kicks pass without laying, so bands never bunch up, and every
    // band keeps its thickness whichever way it's going.
    const room = 0.8 * BAND;
    if (this.forwards(t)) {
      const s = this.camera(t) + FAR;
      const last = this.bands[this.bands.length - 1];
      if (last && s - (last.s + last.length) < room) return;
      this.bands.push({ s, length });
    } else {
      const s = this.camera(t) - length - 0.001; // wholly behind you, so it grows in from the edges
      const first = this.bands[0];
      if (first && first.s - (s + length) < room) return;
      this.bands.unshift({ s, length });
      this.first--;
    }
  }

  /**
   * Keeps laying bands `length` long at the end being built, up to time `t`, each a gap (BAND) on from the
   * last, so however thin the bands are the gaps between them stay the same and the speed doesn't change:
   * at full thickness that's a band a beat, on the kick; at the thinnest, two (on the eighths). If the end
   * being built has got well past the last band (stopped, or just turned round), it starts again there.
   */
  fill(t: number, length: number): void {
    const c = this.camera(t);
    if (this.forwards(t)) {
      const end = c + FAR;
      for (;;) {
        const last = this.bands[this.bands.length - 1];
        let s = last ? last.s + last.length + BAND : end;
        if (s > end) return;
        if (s < end - length - BAND) s = end;
        this.bands.push({ s, length });
      }
    } else {
      const end = c - 0.001; // wholly behind you, so it grows in from the edges
      for (;;) {
        const first = this.bands[0];
        // Its far edge a gap behind the nearest band's near edge: laid once you've backed up to it.
        let s = first ? first.s - BAND - length : end - length;
        if (s + length < end) return;
        if (s + length > end + length + BAND) s = end - length;
        this.bands.unshift({ s, length });
        this.first--;
      }
    }
  }

  /** The bands as rings on screen at time `now`, nearest first, dropping those gone out of view at either end. */
  rings(now: number, scale: number, reach: number): Ring[] {
    this.advance(now);
    const c = this.cam;
    const passed = ({ s, length }: { s: number; length: number }): boolean =>
      // Well behind you (a ring laid behind you going backwards waits there a moment before it comes into view).
      s + length - c <= -1 ||
      (this.forwards(now) && s + length - c > 0 && project(s + length - c, scale) > reach);
    while (this.bands.length && passed(this.bands[0])) {
      this.bands.shift();
      this.first++;
    }
    // Gone back into the vanishing point (going backwards), well past it.
    while (this.bands.length && this.bands[this.bands.length - 1].s - c > FAR + 2) this.bands.pop();

    const out: Ring[] = [];
    for (let i = 0; i < this.bands.length; i++) {
      const { s, length } = this.bands[i];
      const near = s - c;
      if (near >= FAR) continue; // not out of the vanishing point yet, or gone back into it
      if (near + length <= 0) continue; // behind you
      const far = Math.min(near + length, FAR); // the rest is still beyond it
      out.push({
        inner: project(far, scale),
        outer: near > 0 ? project(near, scale) : Infinity,
        near: Math.max(near, 0),
        far,
        n: this.first + i,
      });
    }
    return out;
  }
}

/**
 * When each stretch of wall was laid, by its distance along the tunnel, so its shape can be looked up
 * (the morph at that time) wherever you are and whichever way you're going. New wall is laid at the end
 * being built, replacing whatever was remembered there.
 */
export class Wall {
  private xs: number[] = [];
  private ts: number[] = [];

  /** Wall laid at `x` at time `t`, at the far end (forwards) or the near end (backwards). */
  lay(x: number, t: number, forwards: boolean): void {
    const { xs, ts } = this;
    if (forwards) {
      while (xs.length && xs[xs.length - 1] >= x) {
        xs.pop();
        ts.pop();
      }
      xs.push(x);
      ts.push(t);
    } else {
      while (xs.length && xs[0] <= x) {
        xs.shift();
        ts.shift();
      }
      xs.unshift(x);
      ts.unshift(t);
    }
  }

  /** Forgets wall outside `from` to `to` (well out of sight). */
  keep(from: number, to: number): void {
    while (this.xs.length > 2 && this.xs[1] < from) {
      this.xs.shift();
      this.ts.shift();
    }
    while (this.xs.length > 2 && this.xs[this.xs.length - 2] > to) {
      this.xs.pop();
      this.ts.pop();
    }
  }

  /** When the wall at `x` was laid (`fallback` if none has been). */
  timeAt(x: number, fallback: number): number {
    const { xs, ts } = this;
    const n = xs.length;
    if (!n) return fallback;
    if (x <= xs[0]) return ts[0];
    if (x >= xs[n - 1]) return ts[n - 1];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    return ts[lo] + ((ts[hi] - ts[lo]) * (x - xs[lo])) / (xs[hi] - xs[lo] || 1);
  }

  /** The earliest time any remembered wall was laid. */
  oldest(fallback: number): number {
    return this.ts.length ? Math.min(...this.ts) : fallback;
  }
}
