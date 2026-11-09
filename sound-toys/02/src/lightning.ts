// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { SAMPLES } from './shapes';
import { FAR } from './tunnel';

/**
 * Lightning: a jagged bolt cracking along the tunnel wall from the vanishing point towards you, with a few
 * forks. It lives on the wall (a depth and a place round the cross-section for each point), so it turns
 * and bends with the tunnel and hides round corners like the rest of it. It flickers: a flash, nearly
 * out, a second flash in a new shape, then fading.
 */

/** One jagged line on the wall: each point's depth, and where round the cross-section it is (in samples). */
export interface Fork {
  z: Float64Array;
  at: Float64Array;
}

/** How long a strike lasts, in seconds. */
export const STRIKE = 0.34;
/** The nearest a bolt reaches: past the screen edge. */
const NEAR = 0.05;
const POINTS = 56;

/** A bolt: the main line from the vanishing point to you, and forks off it towards you, more the stronger it is. */
export function bolt(random: () => number = Math.random, intensity = 1): Fork[] {
  const forks: Fork[] = [];
  const line = (z0: number, at0: number, points: number, wander: number): Fork => {
    const z = new Float64Array(points);
    const at = new Float64Array(points);
    // Evenly in 1/depth, so the steps are about even on screen.
    const a = 1 / z0;
    const b = 1 / NEAR;
    let place = at0;
    let drift = (random() - 0.5) * wander * 0.5;
    for (let i = 0; i < points; i++) {
      z[i] = 1 / (a + ((b - a) * i) / (POINTS - 1));
      at[i] = place;
      // Deep in the tunnel a step round the wall is small on screen, so it kinks harder there: about as
      // jagged on screen all the way out.
      const reach = wander * Math.min(3, Math.max(0.25, z[i]));
      drift = drift * 0.6 + (random() - 0.5) * reach;
      place += drift + (random() - 0.5) * reach * 1.5; // a lean, plus a sharp kink each step
    }
    return { z, at };
  };
  const main = line(FAR * 0.97, random() * SAMPLES, POINTS, SAMPLES * 0.02);
  forks.push(main);
  const branches = Math.round(intensity * (2 + random() * 3));
  for (let i = 0; i < branches; i++) {
    const from = 4 + Math.floor(random() * (POINTS - 14));
    const length = 4 + Math.floor(random() * 8);
    const fork = line(main.z[from], main.at[from], Math.min(length, POINTS - from), SAMPLES * 0.035);
    forks.push(fork);
  }
  return forks;
}

/**
 * A strike: when it begins, how strong it is (0 to 1: brightness, thickness, the flash and the forks; for
 * now picked at random, later to come from the music's amplitude), and its two shapes (the flash, and
 * the second flash after the flicker).
 */
export interface Strike {
  start: number;
  intensity: number;
  shapes: [Fork[], Fork[]];
}

export const strike = (start: number, intensity = 1, random: () => number = Math.random): Strike => ({
  start,
  intensity,
  shapes: [bolt(random, intensity), bolt(random, intensity)],
});

/**
 * How bright a strike is `t` seconds in (0 to 1), and which of its shapes shows: a flash, nearly out, a
 * second flash, then fading away.
 */
export function flicker(t: number): { a: number; shape: 0 | 1 } {
  if (t < 0 || t >= STRIKE) return { a: 0, shape: 0 };
  if (t < 0.05) return { a: 1, shape: 0 };
  if (t < 0.09) return { a: 0.15, shape: 0 };
  if (t < 0.15) return { a: 0.95, shape: 1 };
  return { a: 0.7 * (1 - (t - 0.15) / (STRIKE - 0.15)) ** 2, shape: 1 };
}
