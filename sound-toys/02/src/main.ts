// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { BEAT, Kick } from './kick';
import { Keybed } from './keybed';
import { Instrument, PARAMS } from './instrument';
import { Midi } from './midi';
import { Panel } from './panel';
import type { Control } from './controls';
import '../../../shared/lab-nav.css';
import { loadManifest, locate, renderLevel, type Level } from '../../../shared/lab-nav';
import { bend, sideways } from './path';
import { MORPH, Morph, NEAREST, RIB, SAMPLES, SHAPES, squareFor } from './shapes';
import { BAND, FAR, PER_BEAT, Tunnel, Wall, project } from './tunnel';
import { STRIKE, flicker, strike, type Fork, type Strike } from './lightning';
import './styles.css';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const hint = document.getElementById('hint') as HTMLElement;
const warning = document.getElementById('warning') as HTMLElement;
const toast = document.getElementById('toast') as HTMLElement;
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let toastTimer = 0;
/** Shows `text` briefly at the top of the screen. */
function say(text: string): void {
  toast.textContent = text;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.hidden = true), 1500);
}
const g = canvas.getContext('2d')!;

/** The tunnel's scale (a ring's radius one unit ahead), as a share of the shorter side of the screen. */
const SCALE = 0.21;
/** Whether the bands are solid (the gaps between them stay open), alternating front to back. */
const SOLID = true;
/**
 * How thick the rings are, set with ↑ and ↓: five steps, as a share of the full band (half the beat's length
 * along the tunnel). Step 1 is no length at all: just the ring's outline, as thin as the wires. Like a
 * shape, a new thickness is laid with each ring as it comes out of the vanishing point, easing in over a
 * morph's four beats, so it flows down the tunnel.
 */
const THICKNESS = [0, 0.1, 0.25, 0.5, 1];
let thickness = THICKNESS.length; // 1 to 5
let thickFrom = 1;
let thickTo = 1;
let thickStart = -Infinity;
/** The thickness laid at time `t` on the audio clock, as a share of the full band. */
const thicknessAt = (t: number): number =>
  thickFrom + (thickTo - thickFrom) * Math.min(1, Math.max(0, (t - thickStart) / MORPH));
/** The solid rings' colour: one flat colour for now. */
let FILL = 'rgb(222, 104, 128)';
let keyGlow = '';
/** The dark behind the lines. */
let INK = '#0c0a0d';

/**
 * Colour pairs, on 4 to 9: the dark and the rings. 4 is the warm original (its wires in a gradient);
 * the rest clash, loud and high contrast.
 */
const PALETTES: { ink: string; fill: string; glow?: boolean }[] = [
  { ink: '#0c0a0d', fill: 'rgb(222, 104, 128)', glow: true }, // 4: pink on near-black
  { ink: '#ff00a8', fill: '#00ff3c' }, // 5: acid green on hot magenta
  { ink: '#00f0ff', fill: '#ff0033' }, // 6: red on cyan
  { ink: '#2a00ff', fill: '#fff200' }, // 7: yellow on electric blue
  { ink: '#6a00ff', fill: '#ff5a00' }, // 8: orange on violet
  { ink: '#000000', fill: '#ffffff' }, // 9: white on black
];
let palette = 0;

/** How long a change of palette takes to blend through, in seconds. */
const BLEND = 2;
type RGB = [number, number, number];
const rgb = (c: string): RGB =>
  c.startsWith('#')
    ? [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]
    : (c.match(/\d+/g)!.slice(0, 3).map(Number) as RGB);
const css = ([r, g, b]: RGB) => `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
const mix = (a: RGB, b: RGB, k: number): RGB => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];
/** The blend under way: from the colours showing when it began, to the palette's, starting at `start` (seconds). */
let blend = { start: -Infinity, ink: rgb(PALETTES[0].ink), fill: rgb(PALETTES[0].fill) };
let shown = { ink: blend.ink, fill: blend.fill };

/**
 * The strobe, on S (off to start: it flashes hard): the two colours swap on every beat, every eighth or
 * every sixteenth, locked to the kick.
 */
const STROBES = [0, 1, 2, 4]; // swaps a beat: off, beats, eighths, sixteenths
let strobe = 0;
/** Whether the tunnel sweeps left and right round bends (src/path.ts). Parked: it runs straight. */
const BENDS = false;
/** A bar, in seconds. */
const BAR = 4 * BEAT;
/**
 * The speeds the tunnel turns at, set with the arrow keys: in five even steps either way, up to one turn every
 * 4 bars. Level 0 holds still; positive is clockwise.
 */
const TURN_LEVELS = 5;
const FASTEST_TURN = 4 * BAR;
const turnSpeed = (level: number): number => (level / TURN_LEVELS) * ((2 * Math.PI) / FASTEST_TURN);
/** How quickly the turn eases to a new speed (per second; about a quarter of a second to get most of the way). */
const EASE = 8;

const tunnel = new Tunnel();
/** Kicks since the start, for the lightning on every other one. */
let kicks = 0;
/** Whether lightning strikes on the beat (L), and whether the wire lines show (W). */
let lightning = false;
let wires = false;
/** When the first kick since starting lands: the rings between kicks follow on from it. */
let firstKick = Infinity;
const kick = new Kick((when) => {
  firstKick = Math.min(firstKick, when);
  tunnel.kick(when, BAND * thicknessAt(when));
  // Lightning on every other kick (the first, third, fifth…), at a strength picked at random for now: in
  // time, the music's amplitude. Kicks are scheduled a moment ahead on the audio clock; the strike waits for it.
  if (kicks++ % 2 === 0 && lightning)
    strikes.push(strike(performance.now() / 1000 + (when - kick.now()), randomIntensity()));
});
/** A strike's strength, for now: anywhere from faint to full, leaning strong. */
const randomIntensity = () => 0.25 + 0.75 * Math.sqrt(Math.random());
const morph = new Morph();
/** When each stretch of wall was laid, so it keeps its shape whichever way you travel. */
const wall = new Wall();

let w = 0;
let h = 0;
function resize(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  w = window.innerWidth;
  h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  squareFor(w / h); // the square takes the window's shape
}
window.addEventListener('resize', resize);
resize();

/**
 * Where you've dragged the vanishing point, from the middle of the screen, in pixels. The tunnel leans
 * that way more and more with depth, so its far end lands there and the near end stays put: a way to try
 * out corners.
 */
let lean = { x: 0, y: 0 };

/**
 * The sway: the vanishing point swinging left and right on its own, once every four beats, like a hand
 * flicking a rope. The far end leads and each nearer stretch follows a little later (half a swing later by
 * the time it reaches you, where it hardly moves), so a wave rolls down the tunnel, as big as the swing. A turns it off and
 * on, easing out and in.
 */
/**
 * How far it swings either way, as a share of the window's width (the wave scales with it): over 32 beats,
 * from tiny out to SWAY_MOST and back, again and again.
 */
const SWAY_LEAST = 0.01;
const SWAY_MOST = 0.09;
const SWAY_CYCLE = 32 * BEAT;
const swayReach = (t: number) =>
  SWAY_LEAST + ((SWAY_MOST - SWAY_LEAST) * (1 - Math.cos((2 * Math.PI * t) / SWAY_CYCLE))) / 2;
const SWAY_PERIOD = 4 * BEAT;
const WAVE = 2 * BEAT; // how long the swing takes to travel from the vanishing point to you: half a swing, so the tunnel bends into an S
let swaying = true;
let swayAmount = 1; // eases to 1 (on) or 0 (off)
let swayNow = 0; // this frame's time on the audio clock
// The middle of the tunnel moves well too (falling off with the square root of depth, not straight down to
// you), so the wave shows along its length; the end nearest you stays steady.
// The wave runs from the end you're heading for, like a snake's head pulling its body after it: going
// forwards the near end leads and the swing travels away down the tunnel; going backwards the far end
// leads and it travels towards you. (`heading`, from 1 to −1 with the tunnel's speed, blends the two
// through a turn round.)
let heading = 1;
/** B flips between that (the snake) and the old way, the far end always leading: for an A/B. */
let snake = true;
/**
 * One axis of the sway at depth `z`: a swing every `period` seconds, `reach` of the window's width either
 * way, running down the tunnel from the end you're heading for.
 */
function swing(z: number, period: number, reach: number): number {
  const lead = snake ? (1 + heading) / 2 : 0; // 1: the near end leads; 0: the far end
  const behind = (lead * (z / FAR) + (1 - lead) * ((FAR - z) / FAR)) * WAVE;
  return swayAmount * reach * w * Math.sin((2 * Math.PI * (swayNow - behind)) / period) * Math.sqrt(z / FAR);
}

/**
 * Up and down too, to roam the space: a swing every six beats against the four of left and right, so the
 * two drift in and out of step, and swelling and fading on its own longer cycle (48 beats), so the path is
 * sometimes side to side, sometimes up and down, sometimes round and about.
 */
const SWAY_Y_PERIOD = 6 * BEAT;
const SWAY_Y_CYCLE = 48 * BEAT;
const SWAY_Y_MOST = 0.07;
const swayYReach = (t: number) => (SWAY_Y_MOST * (1 - Math.cos((2 * Math.PI * t) / SWAY_Y_CYCLE))) / 2;
const swayX = (z: number) => swing(z, SWAY_PERIOD, swayReach(swayNow));
const swayY = (z: number) => swing(z, SWAY_Y_PERIOD, swayYReach(swayNow));

/**
 * Twisting into the turns, now and then: the whole view rolls towards the way the far end has swung, as a
 * plane banks into a bend, up to BANK. It comes and goes over 64 beats, there about half the time.
 */
const BANK = (18 * Math.PI) / 180;
const BANK_CYCLE = 64 * BEAT;
const bankAt = (t: number): number => {
  const on = Math.max(0, Math.sin((2 * Math.PI * t) / BANK_CYCLE)) ** 2;
  return BANK * on * (swayX(FAR) / (SWAY_MOST * w));
};

/** How far across the screen the wall `z` ahead is pushed by the lean and the sway. */
const leanX = (z: number) => (lean.x * z) / FAR + swayX(z);
const leanY = (z: number) => (lean.y * z) / FAR + swayY(z);

/** The turn speed's level (−5 to 5), how fast it's turning now (radians a second, easing to the level's speed), and how far it's turned. */
let turnLevel = 0;
let spin = 0;
let turn = 0;
/** How long 0 takes to bring the turn and the vanishing point back to the start, in seconds. */
const HOME = 3;

/** Winding the turn home (after 0): from where it was at `start`, at the speed it was turning, easing to a stop upright HOME seconds later. */
let home: { start: number; from: number; to: number; v: number } | null = null;
/** The vanishing point gliding back to the middle (after 0), from where it was at `start`. */
let leanHome: { start: number; from: { x: number; y: number } } | null = null;

/** The Hermite curve from `from` at speed `v` to rest at `to`, over HOME seconds, a share `u` of the way. */
function windAt(from: number, to: number, v: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * from + (u3 - 2 * u2 + u) * HOME * v + (3 * u2 - 2 * u3) * to;
}

/** Starts winding home: to whichever upright it can reach most gently from how it's turning now. */
function goHome(clock: number): void {
  const from = ((turn % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  turn = from;
  const v = spin;
  let best = 0;
  let gentlest = Infinity;
  for (let n = -2; n <= 3; n++) {
    const to = n * 2 * Math.PI;
    // The fastest it would have to go on the way (sampled).
    let fastest = 0;
    for (let i = 1; i <= 30; i++) {
      const step = Math.abs(windAt(from, to, v, i / 30) - windAt(from, to, v, (i - 1) / 30));
      fastest = Math.max(fastest, step);
    }
    if (fastest < gentlest) {
      gentlest = fastest;
      best = to;
    }
  }
  home = { start: clock, from, to: best, v };
  leanHome = { start: clock, from: { ...lean } };
}
let last = performance.now();

/** This frame's turn, as its cosine and sine. */
let cos = 1;
let sin = 0;

/** The cross-section `depth` ahead: the shape it was given as it was laid (src/tunnel.ts, Wall). */
const shapeAt = (now: number, depth: number) => morph.at(wall.timeAt(tunnel.camera(now) + depth, now));

/** Where the middle of the cross-section `z` ahead sits on screen. */
let centreX = (_z: number) => 0;
let centreY = (_z: number) => 0;

/**
 * Adds the cross-section `z` ahead, at size `size` (plus `grow` pixels), to the current path, through every
 * `stride`-th point of its outline (every other, by default: well under a pixel off, at half the work).
 */
function trace(now: number, z: number, size: number, stride = 2, grow = 0): void {
  // Through every `stride`-th point the outline cuts its curves short a little: push it out by as much.
  const sag = stride > 2 ? size * (1 - Math.cos((Math.PI * stride) / SAMPLES)) * 1.5 : 0;
  const shape = shapeAt(now, z);
  const x = centreX(z);
  const y = centreY(z);
  for (let i = 0; i < SAMPLES; i += stride) {
    const r = size + (grow + sag) / Math.hypot(shape.x[i], shape.y[i]);
    const px = x + (shape.x[i] * cos - shape.y[i] * sin) * r;
    const py = y + (shape.x[i] * sin + shape.y[i] * cos) * r;
    if (i) g.lineTo(px, py);
    else g.moveTo(px, py);
  }
  g.closePath();
}

/** How many slices the tunnel is drawn in, from the screen to the vanishing point. */
const STEPS = 48;
/** And how many more, spaced evenly in depth, for the far stretch (where the first are few and far apart). */
const DEEP_STEPS = 24;
const RIBS = SAMPLES / RIB;
const nearX = new Float64Array(RIBS);
const nearY = new Float64Array(RIBS);
const farX = new Float64Array(RIBS);
const farY = new Float64Array(RIBS);

/** The points the lines along the wall pass through at depth `z`, into (xs, ys). */
function ribPoints(now: number, z: number, scale: number, xs: Float64Array, ys: Float64Array): void {
  const shape = shapeAt(now, z);
  const size = project(z, scale);
  const x = centreX(z);
  const y = centreY(z);
  for (let r = 0; r < RIBS; r++) {
    const i = r * RIB;
    xs[r] = x + (shape.x[i] * cos - shape.y[i] * sin) * size;
    ys[r] = y + (shape.x[i] * sin + shape.y[i] * cos) * size;
  }
}

/**
 * H sends a ring of light through the tunnel, much faster than the tunnel travels, lighting each ring and
 * the wall as it passes; they glow on a moment after it's gone. Going forwards it comes out of the vanishing
 * point towards you; going backwards it runs the other way, in from the edges to the vanishing point.
 */
const PULSE_TIME = 1.5 * BEAT; // from the vanishing point to you
const PULSE_SPEED = FAR / PULSE_TIME; // in tunnel units a second
/** How far ahead of the pulse the light reaches (in tunnel units), and how long the glow lingers behind it (seconds). */
const PULSE_LEAD = 0.08;
const AFTERGLOW = 0.35;
const LIGHT = '255, 238, 222';
/** When each pulse set off (performance clock, seconds). */
/** Each pulse: when it set off (performance clock, seconds), and whether outwards (going forwards) or inwards. */
let pulses: { start: number; out: boolean }[] = [];
interface Pulse {
  z: number;
  out: boolean;
}

/** Where each pulse is now: its depth. */
const pulseDepths = (clock: number): Pulse[] =>
  pulses.map((p) => ({
    z: p.out ? FAR - PULSE_SPEED * (clock - p.start) : PULSE_SPEED * (clock - p.start),
    out: p.out,
  }));

/** How lit the wall at depth `z` is, 0 to 1, given where the pulses are. */
function lightAt(z: number, at: Pulse[]): number {
  let sum = 0;
  for (const p of at) {
    // Ahead of it (the way it's going) the light leads in; behind it, it glows on.
    const d = p.out ? z - p.z : p.z - z;
    sum += d < 0 ? Math.exp(-((d / PULSE_LEAD) ** 2)) : Math.exp(-d / PULSE_SPEED / AFTERGLOW);
  }
  return Math.min(1, sum);
}

/** Strokes the current path again in light, `a` strong (in `light`, an "r, g, b"). */
function glowStroke(a: number, width: number, light = LIGHT): void {
  const op = g.globalCompositeOperation;
  const lw = g.lineWidth;
  const style = g.strokeStyle;
  g.globalCompositeOperation = 'lighter';
  g.strokeStyle = `rgba(${light}, ${a})`;
  g.lineWidth = width;
  g.stroke();
  g.globalCompositeOperation = op;
  g.lineWidth = lw;
  g.strokeStyle = style;
}

/**
 * Lightning (src/lightning.ts), on every other kick while L has it on: the bolt in a cold white, and the whole tunnel
 * lit as it flashes.
 */
const BOLT = '242, 236, 255';
/** How much of the tunnel a full-strength flash lights. */
const FLASH = 0.45;
let strikes: Strike[] = [];

/** Where on screen the wall point `at` samples round the cross-section `z` ahead is. */
function wallPoint(now: number, z: number, at: number, scale: number): [number, number] {
  const shape = shapeAt(now, z);
  const k = ((at % SAMPLES) + SAMPLES) % SAMPLES;
  const i = Math.floor(k);
  const j = (i + 1) % SAMPLES;
  const f = k - i;
  const sx = shape.x[i] + (shape.x[j] - shape.x[i]) * f;
  const sy = shape.y[i] + (shape.y[j] - shape.y[i]) * f;
  const size = project(z, scale) * 0.985; // just inside the wall line, so it reads as on the wall
  return [centreX(z) + (sx * cos - sy * sin) * size, centreY(z) + (sx * sin + sy * cos) * size];
}

/** Adds the bolt's steps whose nearer end falls between depths z0 and z1 to the current path. */
function boltSteps(now: number, forks: Fork[], z0: number, z1: number, scale: number): boolean {
  let any = false;
  for (const { z, at } of forks) {
    for (let i = 1; i < z.length; i++) {
      if (z[i] < z0 || z[i] >= z1) continue;
      const [ax, ay] = wallPoint(now, z[i - 1], at[i - 1], scale);
      const [bx, by] = wallPoint(now, z[i], at[i], scale);
      g.moveTo(ax, ay);
      g.lineTo(bx, by);
      any = true;
    }
  }
  return any;
}

function draw(): void {
  const cx = w / 2;
  const cy = h / 2;
  const scale = SCALE * Math.min(w, h);
  const now = kick.now();
  const k = BENDS && kick.origin ? bend(now - kick.origin) : 0;
  // A ring is gone once even the nearest part of its inner edge is past the corners.
  const reach =
    (Math.hypot(cx, cy) +
      Math.abs(sideways(1, k, scale)) +
      Math.hypot(lean.x, lean.y) +
      Math.hypot(SWAY_MOST, SWAY_Y_MOST) * w) /
    NEAREST;

  // Clockwise is a growing angle, as screen y runs down.
  const clock = performance.now();
  const dt = Math.min(0.1, (clock - last) / 1000);
  last = clock;
  if (home) {
    const u = Math.min(1, (clock - home.start) / 1000 / HOME);
    const next = windAt(home.from, home.to, home.v, u);
    if (dt > 0) spin = (next - turn) / dt;
    turn = next;
    if (u >= 1) {
      home = null;
      turn = 0;
      spin = 0;
    }
  } else {
    spin += (turnSpeed(turnLevel) - spin) * (1 - Math.exp(-EASE * dt));
    turn = (turn + spin * dt) % (2 * Math.PI);
  }
  if (leanHome) {
    const u = Math.min(1, (clock - leanHome.start) / 1000 / HOME);
    const ease = 1 - u * u * (3 - 2 * u); // smoothstep, from 1 to 0
    lean = { x: leanHome.from.x * ease, y: leanHome.from.y * ease };
    if (u >= 1) leanHome = null;
  }
  cos = Math.cos(turn);
  sin = Math.sin(turn);
  // The wall nearest you came out of the vanishing point about this long ago.
  // Lay this moment's wall at the end being built, and forget wall and morphs long out of sight.
  wall.lay(tunnel.layingAt(now), now, tunnel.forwards(now));
  wall.keep(tunnel.camera(now) - 1, tunnel.camera(now) + FAR + 1);
  morph.forget(wall.oldest(now) - 1);

  // This frame's colours: the palette, swapped back and forth by the strobe.
  // (A new palette blends in over BLEND seconds, smoothly; the strobe's swaps stay hard.)
  const colours = PALETTES[palette];
  const u = Math.min(1, Math.max(0, (performance.now() / 1000 - blend.start) / BLEND));
  const eased = u * u * (3 - 2 * u);
  shown = { ink: mix(blend.ink, rgb(colours.ink), eased), fill: mix(blend.fill, rgb(colours.fill), eased) };
  const rate = STROBES[strobe];
  const swapped = rate > 0 && Math.floor(((now - kick.origin) * rate) / BEAT) % 2 === 1;
  INK = css(swapped ? shown.fill : shown.ink);
  FILL = css(swapped ? shown.ink : shown.fill);
  // The keybed glows in the rings' colour (not strobing).
  const keyColour = css(shown.fill);
  if (keyColour !== keyGlow) {
    keybed.glow = keyGlow = keyColour;
    document.documentElement.style.setProperty('--glow', keyColour);
  }
  document.body.style.background = INK;
  g.fillStyle = INK;
  g.fillRect(0, 0, w, h);

  // Wireframe: thin warm lines on the dark, peach near you, deepening to pink and fading out into the
  // dark at the far end. (Nearness on screen stands in for nearness in the tunnel: the further from the
  // vanishing point, the nearer.)
  swayAmount += ((swaying ? 1 : 0) - swayAmount) * (1 - Math.exp(-dt / 0.6));
  swayNow = now;
  heading = tunnel.speedAt(now);
  // Banking into the turn: the whole view rolls about the middle of the screen (the wall reaches past
  // the corners, so nothing shows round the edges).
  g.save();
  g.translate(cx, cy);
  g.rotate(bankAt(now) * swayAmount);
  g.translate(-cx, -cy);
  const vx = cx + leanX(FAR);
  const vy = cy + leanY(FAR);
  const glow = g.createRadialGradient(vx, vy, 0, vx, vy, Math.min(w, h) * 0.75 + Math.hypot(lean.x, lean.y));
  glow.addColorStop(0, 'rgba(176, 52, 98, 0)');
  glow.addColorStop(0.06, 'rgba(176, 52, 98, 0.35)');
  glow.addColorStop(0.3, 'rgba(222, 104, 128, 0.9)');
  glow.addColorStop(1, 'rgba(255, 204, 160, 1)');
  // The wires: the warm gradient on the original palette, otherwise the rings' colour.
  g.strokeStyle = colours.glow && !swapped && u >= 1 ? glow : FILL;
  g.lineWidth = 1.25;
  g.lineJoin = 'round';

  centreX = (z) => cx + sideways(z, k, scale) + leanX(z);
  centreY = (z) => cy + leanY(z);

  // A cross-section at each edge of each kick's band, nearest first.
  // Every band not yet behind you (a band already past the screen edge still carries the wall's lines
  // from there on; its edges are skipped below).
  // Thinner rings, closer together, at the same speed: more of them between kicks, so the gap between them
  // stays the same (a full band's length).
  if (kick.running && now >= firstKick) tunnel.fill(now, BAND * thicknessAt(now));
  const rings = tunnel.rings(now, scale, Infinity);
  const edges: { z: number; size: number }[] = [];
  for (const ring of rings) {
    if (ring.outer <= reach) edges.push({ z: ring.near, size: ring.outer });
    if (ring.inner <= reach) edges.push({ z: ring.far, size: ring.inner });
  }
  edges.sort((a, b) => a.z - b.z);
  let e = 0;
  // Each kick's band is solid and the gap after it open: front to back, solid, open, solid…
  const solids = SOLID ? rings.filter((ring) => ring.inner <= reach) : [];
  let f = 0;
  const seconds = performance.now() / 1000;
  const trail = PULSE_SPEED * AFTERGLOW * 6; // how far behind a pulse its glow still shows
  pulses = pulses.filter((p) => PULSE_SPEED * (seconds - p.start) < FAR + trail);
  const lit = pulseDepths(seconds);
  strikes = strikes.filter((st) => seconds - st.start < STRIKE);
  const bolts = strikes.map((st) => {
    const { a, shape } = flicker(seconds - st.start);
    return { a: a * st.intensity, width: 1.2 + 1.8 * st.intensity, forks: st.shapes[shape] };
  });
  const flash = Math.min(
    1,
    bolts.reduce((sum, b) => sum + b.a * FLASH, 0),
  );
  const lights = lit.length > 0 || flash > 0;
  const lightHere = (z: number) => Math.min(1, (lit.length ? lightAt(z, lit) : 0) + flash);
  const edgesBefore = (z: number) => {
    // Solid rings, each filled between its near edge (or the screen's, once it's past you) and its far one,
    // and outlined as thin as the wires, so a ring of no length is still a line.
    if (f < solids.length && solids[f].near < z) {
      const style = g.strokeStyle;
      g.fillStyle = FILL;
      g.strokeStyle = FILL;
      // One at a time, so where two rings overlap they don't cancel each other out.
      for (; f < solids.length && solids[f].near < z; f++) {
        const ring = solids[f];
        // Seen through its own near edge: round a bend, its far edge mustn't show past it.
        const own = ring.outer <= reach;
        if (own) {
          g.save();
          g.beginPath();
          trace(now, ring.near, ring.outer, 4, 1);
          g.clip();
        }
        g.beginPath();
        if (own) trace(now, ring.near, ring.outer);
        else g.rect(-w, -h, 3 * w, 3 * h);
        trace(now, ring.far, ring.inner);
        g.fill('evenodd');
        g.stroke();
        // Lit by the light pulse or a flash: the whole band, edge to edge, as the light passes through it.
        if (lights) {
          const a = Math.max(
            lightHere(ring.near),
            lightHere((ring.near + ring.far) / 2),
            lightHere(ring.far),
          );
          if (a >= 0.02) {
            const op = g.globalCompositeOperation;
            g.globalCompositeOperation = 'lighter';
            g.fillStyle = `rgba(${LIGHT}, ${a * 0.85})`;
            g.fill('evenodd');
            g.fillStyle = FILL;
            g.globalCompositeOperation = op;
          }
        }
        if (own) g.restore();
      }
      g.strokeStyle = style;
    }
    if (!wires) {
      while (e < edges.length && edges[e].z < z) e++;
      return;
    }
    const first = e;
    g.beginPath();
    for (; e < edges.length && edges[e].z < z; e++) trace(now, edges[e].z, edges[e].size);
    g.stroke();
    if (!lights) return;
    for (let i = first; i < e; i++) {
      const a = lightHere(edges[i].z);
      if (a < 0.02) continue;
      g.beginPath();
      trace(now, edges[i].z, edges[i].size);
      glowStroke(a, 2);
    }
  };

  // The lines along the wall run only where kicks have laid it: through each unbroken run of rings, a beat
  // apart. Before the first kick there's no tunnel; stop and start again and there's a hole in it.
  const runs: [number, number][] = [];
  for (let i = 0; wires && i < rings.length;) {
    let j = i;
    while (j + 1 < rings.length && rings[j + 1].near - rings[j].near < PER_BEAT * 1.5) j++;
    if (!SOLID) runs.push([rings[i].near, rings[j].far]);
    // With solid bands, the lines run only across the open gaps between them.
    else for (let k = i; k < j; k++) runs.push([rings[k].far, rings[k + 1].near]);
    i = j + 1;
  }
  // The stretch between you and the nearest ring is wall too, once a ring has gone past (only the very
  // first ring has nothing in front of it): the lines run on to the screen's edge there, so they don't
  // drop out of the corners each time a ring leaves.
  const front = rings[0];
  if (wires && front && front.n !== 0 && front.near > 0 && front.near < PER_BEAT * 1.5) {
    if (SOLID) runs.unshift([0, front.near]);
    else if (runs.length) runs[0][0] = 0;
  }

  // You're inside the tunnel, so you see only as far round a bend as the wall nearer you lets you. Draw it
  // in slices from the screen to the vanishing point (evenly in 1/depth, so evenly on screen), each slice
  // seen only through every cross-section nearer than it: through the opening the wall leaves.
  const nearest = 1 / (reach / scale + 1 / FAR);
  // Evenly in 1/depth (evenly on screen), plus evenly in depth, so the far stretch is cut finely enough
  // to hide what's round a bend there too.
  const cuts: number[] = [];
  for (let s = 0; s <= STEPS; s++) cuts.push(1 / (1 / nearest + ((1 / FAR - 1 / nearest) * s) / STEPS));
  for (let s = 1; s < DEEP_STEPS; s++) cuts.push(nearest + ((FAR - nearest) * s) / DEEP_STEPS);
  cuts.sort((a, b) => a - b);
  const slices = cuts.length - 1;
  g.save();
  edgesBefore(nearest);
  for (let s = 0; s < slices; s++) {
    const z0 = cuts[s];
    const z1 = cuts[s + 1];
    // The opening here (a touch wider than the wall, so the lines on it aren't cut in half).
    g.beginPath();
    trace(now, z0, project(z0, scale), 4, 2);
    g.clip();

    g.beginPath();
    for (const [from, to] of runs) {
      const lo = Math.max(z0, from);
      const hi = Math.min(z1, to);
      if (lo >= hi) continue;
      ribPoints(now, lo, scale, nearX, nearY);
      ribPoints(now, hi, scale, farX, farY);
      for (let r = 0; r < RIBS; r++) {
        g.moveTo(nearX[r], nearY[r]);
        g.lineTo(farX[r], farY[r]);
      }
    }
    g.stroke();
    if (lights) {
      const a = lightHere((z0 + z1) / 2);
      if (a >= 0.02) glowStroke(a * 0.8, 1.6);
      // The pulse itself, a bright ring, as it passes through this slice (with the wires: with only solid
      // rings, it shows in the rings it lights).
      for (const { z: zp } of wires || !SOLID ? lit : []) {
        if (zp < z0 || zp >= z1) continue;
        g.beginPath();
        trace(now, zp, project(zp, scale));
        glowStroke(1, 3);
      }
      // The lightning in this slice: a faint wide line under a bright thin one.
      for (const b of bolts) {
        if (b.a < 0.02) continue;
        g.beginPath();
        if (!boltSteps(now, b.forks, z0, z1, scale)) continue;
        glowStroke(b.a * 0.3, b.width * 2.8, BOLT);
        glowStroke(b.a, b.width, BOLT);
      }
    }
    edgesBefore(s + 1 < slices ? z1 : Infinity);
  }
  g.restore();
  g.restore(); // the bank

  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

// ---- Actions: the same from a key, a MIDI controller, or the drawer.

/** Starts or stops the tunnel, and the sound with it. */
function toggle(): void {
  kick.toggle();
  firstKick = Infinity;
  instrument.setRunning(kick.running);
  goButton.classList.toggle('on', kick.running);
  goButton.textContent = kick.running ? 'Stop' : 'Start';
  hint.hidden = true;
  warning.hidden = true;
}
/** Steps the turn: a notch faster clockwise (or slower anticlockwise), or the other way. */
function stepTurn(by: number): void {
  if (home) {
    turn %= 2 * Math.PI;
    home = null; // a new turn takes over from wherever the wind home has got to
  }
  turnLevel = Math.max(-TURN_LEVELS, Math.min(TURN_LEVELS, turnLevel + by));
}
/** A light through the tunnel: out from the vanishing point going forwards, in to it going backwards. */
const light = () => pulses.push({ start: performance.now() / 1000, out: tunnel.speedAt(kick.now()) >= 0 });
/** The rings' thickness, 1 (a line) to 5 (the full band). */
function setThickness(step: number): void {
  thickness = Math.max(1, Math.min(THICKNESS.length, step));
  // Running, it eases in from wherever it's got to; stopped, it simply becomes the thickness.
  const t = kick.now();
  thickFrom = kick.running ? thicknessAt(t) : THICKNESS[thickness - 1];
  thickTo = THICKNESS[thickness - 1];
  thickStart = t;
}
const reverse = () => tunnel.reverse(kick.now());
function fullScreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => {});
}
/** Back to the start over HOME seconds: the turn wound down and upright, the vanishing point to the middle. */
function reset(): void {
  turnLevel = 0;
  goHome(performance.now());
}
/** A colour palette, blending from whatever's showing now (even mid-blend). */
function setPalette(n: number): void {
  blend = { start: performance.now() / 1000, ink: shown.ink, fill: shown.fill };
  palette = ((n % PALETTES.length) + PALETTES.length) % PALETTES.length;
}
let shape = 0;
/** A shape: running, it morphs in over the next few rings; stopped, it simply becomes it. */
function setShape(n: number): void {
  shape = n % SHAPES.length;
  morph[kick.running ? 'go' : 'set'](SHAPES[shape], kick.now());
}
const STROBE_NAMES = ['Off', 'Beats', '1/8', '1/16'];

// ---- The instrument (src/instrument.ts), played from the keybed (src/keybed.ts), a MIDI controller
// (src/midi.ts) and the drawer (src/panel.ts).
const instrument = new Instrument(() => kick.grid());
// Start and stop, top right.
const goButton = byId<HTMLButtonElement>('go');
goButton.addEventListener('click', () => {
  goButton.blur(); // (so Space doesn't press it again)
  toggle();
});
const keybed = new Keybed(document.body, instrument, say);

const step = (v: number, n: number) => Math.round(v * (n - 1));
const controls: Control[] = [
  {
    id: 'sound',
    label: 'Sound',
    group: 'Sound',
    kind: 'button',
    press: () => instrument.stepPreset(1),
    text: () => instrument.sound.name,
  },
  ...PARAMS.map(
    (p): Control => ({
      id: p.id,
      label: p.label,
      group: 'Sound',
      kind: 'range',
      value: () => instrument.param(p.id),
      set: (v) => instrument.setParam(p.id, v),
    }),
  ),
  {
    id: 'volume',
    label: 'Volume',
    group: 'Sound',
    kind: 'range',
    value: () => instrument.param('volume'),
    set: (v) => instrument.setParam('volume', v),
  },
  { id: 'arp', label: 'Arp', group: 'Arp', kind: 'toggle', on: () => instrument.arpOn, press: () => instrument.toggleArp() },
  {
    id: 'hold',
    label: 'Hold',
    group: 'Arp',
    kind: 'toggle',
    on: () => instrument.hold,
    press: () => instrument.setHold(!instrument.hold),
  },
  {
    id: 'pattern',
    label: 'Pattern',
    group: 'Arp',
    kind: 'button',
    press: () => instrument.stepMode(),
    text: () => instrument.modeName,
  },
  { id: 'rate', label: 'Rate', group: 'Arp', kind: 'button', press: () => instrument.stepRate(), text: () => instrument.rateName },
  { id: 'go', label: 'Go', group: 'Tunnel', kind: 'toggle', on: () => kick.running, press: toggle },
  { id: 'kick', label: 'Kick', group: 'Tunnel', kind: 'toggle', on: () => kick.sound, press: () => (kick.sound = !kick.sound) },
  { id: 'reverse', label: 'Reverse', group: 'Tunnel', kind: 'button', press: reverse },
  { id: 'light', label: 'Light', group: 'Tunnel', kind: 'button', press: light },
  { id: 'lightning', label: 'Lightning', group: 'Tunnel', kind: 'toggle', on: () => lightning, press: () => (lightning = !lightning) },
  {
    id: 'strobe',
    label: 'Strobe',
    group: 'Tunnel',
    kind: 'button',
    press: () => (strobe = (strobe + 1) % STROBES.length),
    text: () => STROBE_NAMES[strobe],
  },
  { id: 'wires', label: 'Wires', group: 'Tunnel', kind: 'toggle', on: () => wires, press: () => (wires = !wires) },
  { id: 'sway', label: 'Sway', group: 'Tunnel', kind: 'toggle', on: () => swaying, press: () => (swaying = !swaying) },
  {
    id: 'shape',
    label: 'Shape',
    group: 'Tunnel',
    kind: 'button',
    press: () => setShape(shape + 1),
    text: () => SHAPES[shape],
  },
  {
    id: 'colour',
    label: 'Colour',
    group: 'Tunnel',
    kind: 'button',
    press: () => setPalette(palette + 1),
    text: () => `${palette + 4}`,
  },
  {
    id: 'thickness',
    label: 'Thickness',
    group: 'Tunnel',
    kind: 'range',
    value: () => (thickness - 1) / (THICKNESS.length - 1),
    set: (v) => {
      const s = step(v, THICKNESS.length) + 1;
      if (s !== thickness) setThickness(s);
    },
  },
  {
    id: 'turn',
    label: 'Turn',
    group: 'Tunnel',
    kind: 'range',
    value: () => (turnLevel + TURN_LEVELS) / (2 * TURN_LEVELS),
    set: (v) => {
      const level = step(v, 2 * TURN_LEVELS + 1) - TURN_LEVELS;
      if (level !== turnLevel) stepTurn(level - turnLevel);
    },
  },
  { id: 'reset', label: 'Reset', group: 'Tunnel', kind: 'button', press: reset },
];
const midi = new Midi(controls, instrument);
const panel = new Panel(byId('controls'), controls, midi);
// (While the drawer's open, its controls keep up with keys and knobs.)
window.setInterval(() => {
  if (document.body.classList.contains('drawer-open')) panel.refresh();
}, 100);

// ---- Keys. The letters play notes (src/keybed.ts); with Shift held they go back to the tunnel.
window.addEventListener('keyup', (e) => keybed.up(e));
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (keybed.down(e)) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  // (A slider in the drawer keeps its arrow keys.)
  if (e.code.startsWith('Arrow') && (e.target as HTMLElement).matches?.('input')) return;
  const n = /^(?:Digit|Numpad)([0-9])$/.exec(e.code)?.[1];
  if (n === '0') reset();
  else if (n && Number(n) <= 3) setShape(Number(n) - 1); // 1 2 3: circle, square, triangle
  else if (n) setPalette(Number(n) - 4); // 4 to 9: colours
  else
    switch (e.code) {
      case 'Space':
        e.preventDefault();
        toggle();
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
        e.preventDefault();
        stepTurn(e.code === 'ArrowRight' ? 1 : -1);
        break;
      case 'ArrowUp':
      case 'ArrowDown':
        e.preventDefault();
        setThickness(thickness + (e.code === 'ArrowUp' ? 1 : -1));
        break;
      case 'KeyK':
        kick.sound = !kick.sound;
        say(kick.sound ? 'Kick · on' : 'Kick · off');
        break;
      case 'KeyH':
        light();
        break;
      case 'KeyR':
        reverse();
        break;
      case 'KeyA':
        swaying = !swaying;
        break;
      case 'KeyB':
        snake = !snake;
        say(snake ? 'Wave · snake (leads from where you’re heading)' : 'Wave · old (far end leads)');
        break;
      case 'KeyL':
        lightning = !lightning;
        break;
      case 'KeyW':
        wires = !wires;
        break;
      case 'KeyF':
        fullScreen();
        break;
      case 'KeyS':
        strobe = (strobe + 1) % STROBES.length;
        break;
      case 'KeyM':
        // Shift M: MIDI's Map mode, in the drawer.
        setDrawer(true);
        midi.setLearning(!midi.learning);
        break;
      case 'Escape':
        setDrawer(false);
        if (midi.learning) midi.setLearning(false);
        break;
    }
});

// ---- The drawer: the controls and MIDI, and a level up, the lab (shared/lab-nav.ts).
const HERE = 'sound-toys/02';
const drawer = byId('drawer');
const menu = byId<HTMLButtonElement>('menu');
const homeView = byId('home-view');
const navView = byId('nav-view');
function setDrawer(open: boolean): void {
  document.body.classList.toggle('drawer-open', open);
  menu.setAttribute('aria-expanded', String(open));
  drawer.inert = !open;
  if (open) panel.refresh();
}
menu.addEventListener('click', () => setDrawer(!document.body.classList.contains('drawer-open')));
function showHome(): void {
  navView.hidden = true;
  homeView.hidden = false;
}
async function showLevel(level: Level): Promise<void> {
  const m = await loadManifest();
  homeView.hidden = true;
  navView.hidden = false;
  if (!m) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'back';
    back.textContent = '‹ Back';
    back.addEventListener('click', showHome);
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = 'The lab’s list couldn’t be loaded.';
    navView.replaceChildren(back, p);
    return;
  }
  renderLevel(navView, m, level, { here: HERE, home: showHome, go: (l) => void showLevel(l) });
  navView.querySelector<HTMLElement>('.back, .nav a, .nav button')?.focus({ preventScroll: true });
}
// Back one level: to this experiment's group (named once the lab's list is in; the lab, if it isn't).
const up = byId<HTMLButtonElement>('up');
const groupHere = async (): Promise<{ name: string; group: number } | null> => {
  const m = await loadManifest();
  const at = m && locate(m, HERE);
  return m && at ? { name: m.groups[at.group].name, group: at.group } : null;
};
void groupHere().then((gr) => {
  if (gr) up.textContent = `‹ Back to ${gr.name}`;
});
up.addEventListener('click', () => {
  void groupHere().then((gr) => showLevel(gr ? { at: 'group', group: gr.group } : { at: 'lab' }));
});

// A tap starts and stops it; a drag moves the vanishing point (from where it was, so it doesn't jump).
// It stays where you let go; 0 puts it back in the middle.
const DRAG = 6;
let grab: { id: number; x: number; y: number; from: { x: number; y: number }; moved: boolean } | null = null;
let closing = false;
canvas.addEventListener('pointerdown', (e) => {
  // (A tap while the drawer's open only closes it.)
  closing = document.body.classList.contains('drawer-open');
  if (closing) setDrawer(false);
  leanHome = null; // a drag takes over from wherever the glide home has got to
  grab = { id: e.pointerId, x: e.clientX, y: e.clientY, from: { ...lean }, moved: false };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!grab || e.pointerId !== grab.id) return;
  const dx = e.clientX - grab.x;
  const dy = e.clientY - grab.y;
  if (!grab.moved && Math.hypot(dx, dy) < DRAG) return;
  grab.moved = true;
  lean = {
    x: Math.max(-w / 2, Math.min(w / 2, grab.from.x + dx)),
    y: Math.max(-h / 2, Math.min(h / 2, grab.from.y + dy)),
  };
});
const release = (e: PointerEvent) => {
  if (!grab || e.pointerId !== grab.id) return;
  if (!grab.moved && e.type === 'pointerup' && !closing) toggle();
  grab = null;
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
