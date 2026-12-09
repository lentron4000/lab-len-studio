// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { FEEDBACK } from './audio';
import { ECHO_TIME } from './kick';

/**
 * The delay, seen: a note's ring followed by a ring for each repeat, when it's heard. An echo is a broken
 * ring, in the rings' colour, so it's plainly not a note; as the repeats fade, each is thinner and more
 * broken, its gaps widening till it's scattered dashes. A repeat's size goes with the square root of its
 * level (TOP at most), so the quiet ones still show, and once it's under MIN of the note's it isn't laid.
 * More delay: bigger echoes, less broken, and more of them.
 */
const MIN = 0.08;
/** Even the loudest echo a step thinner than its note, so the note still stands out. */
const TOP = 0.8;
const MOST = 10;
/** How much of the way round an echo is broken: the loudest, and the faintest. */
const GAP = { loud: 0.2, faint: 0.8 };

/** An echo's ring: when, how long, and how much of the way round it's broken. */
export interface Echo {
  t: number;
  length: number;
  gap: number;
}

/** The echoes of a ring `length` long fired at `t`, with `send` (0 to 1) going to the delay. */
export function echoesOf(t: number, length: number, send: number): Echo[] {
  const out: Echo[] = [];
  let level = send;
  for (let k = 1; k <= MOST; k++, level *= FEEDBACK) {
    const share = TOP * Math.sqrt(level);
    if (share < MIN) break;
    const loud = Math.sqrt(level);
    out.push({ t: t + k * ECHO_TIME, length: length * share, gap: GAP.faint + (GAP.loud - GAP.faint) * loud });
  }
  return out;
}

/** The echoes waiting to be laid, soonest first. */
export class Echoes {
  private queue: Echo[] = [];

  add(t: number, length: number, send: number): void {
    for (const e of echoesOf(t, length, send)) {
      let i = this.queue.length;
      while (i > 0 && this.queue[i - 1].t > e.t) i--;
      this.queue.splice(i, 0, e);
    }
  }

  /** Lays every echo due by `now`. */
  due(now: number, lay: (e: Echo) => void): void {
    while (this.queue.length && this.queue[0].t <= now) lay(this.queue.shift()!);
  }

  clear(): void {
    this.queue = [];
  }
}
