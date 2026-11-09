// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { BEAT } from './kick';

/**
 * The tunnel's cross-section: a circle, a square or a triangle, morphing smoothly between them. Each shape
 * is SAMPLES points spaced evenly round its edge, starting at the top and running clockwise, so a morph
 * moves each point straight to its partner on the next shape: straight sides stay straight, and corners
 * slide into place. All three have the area of a circle of radius 1, so none looks bigger than the others.
 * The shape is set as the wall comes out of the vanishing point, so a change flows down the tunnel.
 */

export const SAMPLES = 480;
/** Every this many samples, a line runs along the wall: 48 in all, 12 a side on the square, one at every corner. */
export const RIB = 10;
export const SHAPES = ['circle', 'square', 'triangle'] as const;
export type Shape = (typeof SHAPES)[number];

/**
 * How long a morph takes: four beats. The wall laid down meanwhile carries it, so it spreads
 * over four rings, each edge, inside and out, a step nearer the new shape.
 */
export const MORPH = 4 * BEAT;

export interface Outline {
  x: Float64Array;
  y: Float64Array;
}

/** A regular polygon's distance from the middle at angle `a` (0 to the right, clockwise), for its inradius and a corner's angle. */
function polygon(a: number, sides: number, inradius: number, corner: number): number {
  const wedge = (2 * Math.PI) / sides;
  const off = (((a - corner) % wedge) + wedge) % wedge; // from the last corner
  return inradius / Math.cos(off - wedge / 2);
}

/** A regular polygon's inradius for the area of a unit circle. */
const inradiusFor = (sides: number): number => Math.sqrt(Math.PI / (sides * Math.tan(Math.PI / sides)));

/** A shape's distance from the middle at angle `a`. A square stands flat; a triangle points up (screen y runs down). */
function radius(shape: Shape, a: number): number {
  if (shape === 'square') return polygon(a, 4, inradiusFor(4), Math.PI / 4); // (the window-shaped one: rectangle())
  if (shape === 'triangle') return polygon(a, 3, inradiusFor(3), -Math.PI / 2);
  return 1;
}

/**
 * The square, shaped like the window: a rectangle `aspect` wide for each 1 high, of the same area. Its
 * points run from the top middle, clockwise, a wall line at every corner: each quarter's lines shared
 * between its half of the top and its half of the side by their lengths, and RIB points from line to line.
 */
function rectangle(aspect: number): Outline {
  const b = Math.sqrt(Math.PI / (4 * aspect)); // half the height
  const a = aspect * b; // half the width
  const lines = SAMPLES / RIB / 4; // a quarter's lines
  const top = Math.min(lines - 1, Math.max(1, Math.round((lines * a) / (a + b))));
  // A quarter: from the top middle, along the top to the corner, down to the side's middle.
  const quarter = SAMPLES / 4;
  const qx = new Float64Array(quarter + 1);
  const qy = new Float64Array(quarter + 1);
  const at = (j: number): [number, number] =>
    j <= top ? [(a * j) / top, -b] : [a, -b + (b * (j - top)) / (lines - top)];
  for (let j = 0; j < lines; j++) {
    const [x0, y0] = at(j);
    const [x1, y1] = at(j + 1);
    for (let k = 0; k < RIB; k++) {
      qx[j * RIB + k] = x0 + ((x1 - x0) * k) / RIB;
      qy[j * RIB + k] = y0 + ((y1 - y0) * k) / RIB;
    }
  }
  [qx[quarter], qy[quarter]] = at(lines);
  // The other three quarters, by symmetry.
  const x = new Float64Array(SAMPLES);
  const y = new Float64Array(SAMPLES);
  for (let k = 0; k < quarter; k++) {
    x[k] = qx[k];
    y[k] = qy[k];
    x[quarter + k] = qx[quarter - k];
    y[quarter + k] = -qy[quarter - k];
    x[2 * quarter + k] = -qx[k];
    y[2 * quarter + k] = -qy[k];
    x[3 * quarter + k] = -qx[quarter - k];
    y[3 * quarter + k] = qy[quarter - k];
  }
  return { x, y };
}

/** A shape as SAMPLES points evenly spaced round its edge, from the top, clockwise (the square, `aspect` wide). */
export function outline(shape: Shape, aspect = 1): Outline {
  if (shape === 'square' && aspect !== 1) return rectangle(aspect);
  // Trace it finely from the top (every corner lands on a step), then step round it by equal lengths.
  const fine = SAMPLES * 20;
  const px = new Float64Array(fine + 1);
  const py = new Float64Array(fine + 1);
  const along = new Float64Array(fine + 1);
  for (let i = 0; i <= fine; i++) {
    const a = -Math.PI / 2 + (i / fine) * 2 * Math.PI;
    const r = radius(shape, a);
    px[i] = r * Math.cos(a);
    py[i] = r * Math.sin(a);
    if (i) along[i] = along[i - 1] + Math.hypot(px[i] - px[i - 1], py[i] - py[i - 1]);
  }
  const x = new Float64Array(SAMPLES);
  const y = new Float64Array(SAMPLES);
  let j = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const want = (i / SAMPLES) * along[fine];
    while (along[j + 1] < want) j++;
    const f = (want - along[j]) / (along[j + 1] - along[j] || 1);
    x[i] = px[j] + (px[j + 1] - px[j]) * f;
    y[i] = py[j] + (py[j + 1] - py[j]) * f;
  }
  return { x, y };
}

const OUTLINES = Object.fromEntries(SHAPES.map((s) => [s, outline(s)])) as Record<Shape, Outline>;

/**
 * How near the middle any shape's edge comes, mid-morph or not (a little under the triangle's inradius,
 * or the window-shaped square's, whichever is nearer): how near a ring's edge can come for its size.
 */
export let NEAREST = 0.7;

/**
 * Shapes the square like the window, `aspect` wide for each 1 high. Every ring, morph and remembered
 * shape that is square changes with it.
 */
export function squareFor(aspect: number): void {
  const o = outline('square', aspect);
  OUTLINES.square.x.set(o.x);
  OUTLINES.square.y.set(o.y);
  const b = Math.sqrt(Math.PI / (4 * aspect));
  NEAREST = Math.min(0.7, 0.9 * Math.min(b, aspect * b));
}

interface Step {
  start: number;
  from: Outline;
  to: Outline;
}

/**
 * The cross-section as it morphs, remembered: the tunnel asks what shape it was when each part of the wall
 * came out of the vanishing point, so a new shape travels down the tunnel towards you.
 */
export class Morph {
  private steps: Step[] = [{ start: -Infinity, from: OUTLINES.circle, to: OUTLINES.circle }];
  private readonly out: Outline = { x: new Float64Array(SAMPLES), y: new Float64Array(SAMPLES) };

  /** Head for `shape` from time `t` (now), from wherever the morph is then. */
  go(shape: Shape, t: number): void {
    const here = this.at(t);
    const from = { x: Float64Array.from(here.x), y: Float64Array.from(here.y) };
    this.steps = this.steps.filter((s) => s.start <= t);
    this.steps.push({ start: t, from, to: OUTLINES[shape] });
  }

  /** Becomes `shape` at once from time `t`, with no morph (while the tunnel is stopped, nothing would carry it). */
  set(shape: Shape, t: number): void {
    this.steps = this.steps.filter((s) => s.start < t);
    this.steps.push({ start: t, from: OUTLINES[shape], to: OUTLINES[shape] });
  }

  /** Forgets morphs finished before time `t`, keeping the shape as it stood then. */
  forget(t: number): void {
    while (this.steps.length > 1 && this.steps[1].start + MORPH < t) this.steps.shift();
  }

  /** The cross-section at time `t` (the same arrays each call: copy them to keep them). */
  at(t: number): Outline {
    let i = this.steps.length - 1;
    while (i > 0 && this.steps[i].start > t) i--;
    const { start, from, to } = this.steps[i];
    const k = Math.min(1, Math.max(0, (t - start) / MORPH)); // steady, so the steps are even
    if (k <= 0) return from; // not morphing: the shape as it is
    if (k >= 1) return to;
    const { out } = this;
    for (let j = 0; j < SAMPLES; j++) {
      out.x[j] = from.x[j] + (to.x[j] - from.x[j]) * k;
      out.y[j] = from.y[j] + (to.y[j] - from.y[j]) * k;
    }
    return out;
  }
}
