// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { BEAT } from './kick';

/** One sweep, from bending fully left to fully right (or back), takes 16 bars of four beats. */
export const SWEEP = 16 * 4 * BEAT;

/** How sharply the tunnel bends at most: enough that, at full bend, it turns out of sight past about depth 2. */
export const MAX_BEND = 0.5;

/**
 * How the tunnel bends `t` seconds in: negative to the left, positive to the right. It starts bent fully
 * left, sweeps right over 16 bars, then back.
 */
export const bend = (t: number): number => -MAX_BEND * Math.cos((Math.PI * t) / SWEEP);

/**
 * How far sideways, on screen, the tunnel's middle is at depth `z`, for a bend `k` and the tunnel's
 * `scale`. A tunnel curving at a steady rate drifts sideways by k·z²/2 at depth z, which perspective
 * divides by z: so the far rings swing out further and further, and on a sharp bend out past the near
 * wall, out of sight.
 */
export const sideways = (z: number, k: number, scale: number): number => (scale * k * z) / 2;
