// Recontexturalizers — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import { cover } from './fit';

/**
 * The camera, as a broken TV shows it, drawn on the GPU (WebGL2) every frame: the whole chain the picture
 * once went through, camera to tube, each stage worn (see the shader's own notes).
 */

/** How it's shown. */
export interface View {
  /** Seconds, for what moves by itself. */
  time: number;
  /** Flipped left to right, as a mirror (the camera facing you). */
  mirror: boolean;
  /** How worn, 0 to 1 (the slider). */
  wear: number;
  /** Its lines, device px apart. */
  line: number;
  /** Its colours: 0 the camera's, then Violet, Ice, Acid, Rainbow (PALETTES, in main.ts). */
  palette: number;
}

export interface Renderer {
  resize(width: number, height: number): void;
  /** Draws the video as `view` says; `newFrame` when the video has a frame not yet drawn. */
  draw(video: HTMLVideoElement, view: View, newFrame: boolean): void;
}

const VERTEX = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }
`;


const SCREEN = `#version 300 es
precision highp float;
// The camera's picture now, and the one before (mipmapped: their smallest level is the scene's average).
uniform sampler2D uVideo;
uniform sampler2D uPrev;
uniform vec4 uCrop;
uniform vec2 uScreen;
uniform bool uMirror;
uniform float uLine;
uniform float uTime;
uniform float uWear;
uniform int uPalette;
out vec4 o;
const float PI = 3.14159265;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
/** Noise that's smooth along x (its samples \`span\` apart, eased between): the shape of anything that's
 * passed through a narrow channel. */
float smoothNoise(float x, float span, float seed) {
  float i = floor(x / span);
  float f = fract(x / span);
  return mix(hash(vec2(i, seed)), hash(vec2(i + 1.0, seed)), f * f * (3.0 - 2.0 * f));
}
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 toYiq(vec3 c) {
  return vec3(luma(c), dot(c, vec3(0.596, -0.274, -0.322)), dot(c, vec3(0.211, -0.523, 0.312)));
}
vec3 fromYiq(vec3 c) {
  return vec3(c.x + 0.956 * c.y + 0.621 * c.z, c.x - 0.272 * c.y - 0.647 * c.z, c.x - 1.106 * c.y + 1.703 * c.z);
}
vec3 hsv(float h, float s, float v) {
  vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return v * mix(vec3(1.0), k, s);
}
vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }

// ---- The chain, as the real one runs: camera, composite signal, tape, the set's circuits, the tube. Each
// stage does what the old hardware did, for the reason it did it; uWear (the slider) is how far gone each
// one is. (On screen, y down; a line is uLine device px.)

/** Where a screen point is in the camera's picture. */
vec2 uvOf(vec2 p) {
  vec2 s = clamp(p / uScreen, 0.0, 1.0);
  if (uMirror) s.x = 1.0 - s.x;
  return uCrop.xy + s * uCrop.zw;
}

// 1. The camera: a cheap CCD security camera's.
//  - Interlaced: a frame is two fields, the odd lines taken a moment after the even ones; anything that
//    moved between them is combed. (Here, its two latest frames.)
//  - Few pixels across: its sensor's, a few hundred, fewer as it wears.
//  - Automatic gain: it turns itself up in the dark (and its noise with it) and down in the light, from
//    the whole scene's average, so the picture pumps as you move.
//  - Smear: a CCD reads its charge out down each column; a bright light overflows into the column as it
//    passes, a pale stripe straight up and down through it.
float gainNow;
vec3 camera(vec2 p, float row) {
  // (Its few pixels, as the blur they come to once they're a voltage: a coarser level of the picture, not a
  // grid, which the filters after it would beat against.)
  float sensor = uScreen.x / mix(640.0, 200.0, uWear);
  float texels = sensor * uCrop.z * float(textureSize(uVideo, 0).x) / uScreen.x;
  float lod = log2(max(texels, 1.0));
  vec2 uv = uvOf(p);
  vec3 c = mod(row, 2.0) < 0.5 ? textureLod(uVideo, uv, lod).rgb : textureLod(uPrev, uv, lod).rgb;
  return clamp(c * gainNow, 0.0, 1.0);
}
float smearAt(float x) {
  float s = 0.0;
  for (int i = 0; i < 6; i++) {
    vec2 uv = uvOf(vec2(x, (float(i) + 0.5) / 6.0 * uScreen.y));
    // (Only what's blown out: the sensor's wells full before the gain, not after.)
    s += max(luma(textureLod(uVideo, uv, 1.0).rgb) - 0.975, 0.0);
  }
  return s * 3.0;
}

// 2. The composite signal (NTSC): brightness, and colour riding on a 3.58 MHz subcarrier on top of it, in
//    one wire. The colour has a third of the bandwidth (soft across), and the set can't fully tell them
//    apart: fine brightness detail near the subcarrier's frequency is decoded as false colour (rainbows on
//    stripes and edges), and colour leaks back into the brightness as a crawling checker of dots. (The
//    subcarrier's phase turns half a cycle a line and a frame, so they crawl.) Its colour is told by its
//    phase: any timing error turns the hue (Never The Same Colour).
// 3. The tape (VHS): brightness recorded as FM, a few hundred lines across, with hiss; the colour "under"
//    it, at a tenth the bandwidth: smeared across, a beat late (to the right), and averaged with the line
//    above (its comb filter), so it bleeds downward too. Its colour noise is streaks, not grain, for the
//    same reason: a narrow channel can only change slowly. Dropouts (oxide shed off the tape): the player
//    fills the gap with the line before. Tracking: the heads drift off their tracks, a band of noise and
//    torn lines; the head switch, just before each field ends, tears the bottom lines.
// 4. The set: its sync separator finds each line's start from the signal's lowest level. Stretched tape and
//    a wavering motor make the timing jitter, worst just after the vertical sync, so the top bends
//    (flagging); and a bright line (pushed up, by glitch gear, into where sync lives) drags its own start
//    late: the brighter the line, the further it's shoved. Its peaking circuit sharpens by overshooting:
//    edges come out haloed, ringing off to the right.
vec3 signalAt(vec2 p, float row, float bend) {
  float t = uTime;
  float w = uWear;
  float H = uScreen.y;
  float yN = p.y / H;
  float frame = floor(t * 30.0);
  float line = uLine;

  // Timing: jitter, flagging at the top, the bright line's own drag, tracking and the head switch.
  float dx = (hash(vec2(row, frame)) - 0.5) * line * (0.3 + 1.5 * w);
  float flag = pow(max(0.0, 1.0 - yN / 0.12), 2.0);
  dx += flag * (smoothNoise(t, 0.7, 4.0) - 0.3) * line * (2.0 + 10.0 * w);
  dx += bend;
  float era = floor(t * 0.3);
  float trackY = fract(hash(vec2(era, 3.0)) + t * 0.02);
  float trackW = 0.015 + (0.04 + 0.08 * w) * hash(vec2(era, 4.0));
  float tracking = smoothstep(trackW, 0.0, abs(yN - trackY)) * step(0.5 - 0.45 * w, hash(vec2(era, 5.0)));
  dx += tracking * hash(vec2(row, floor(t * 20.0))) * line * 8.0;
  float head = smoothstep(0.955 - 0.03 * w, 0.975, yN);
  dx += head * (line * 5.0 + hash(vec2(row, frame)) * line * 10.0);
  // Dropout: the line before, instead.
  float dropAt = hash(vec2(row, frame + 1.0)) * uScreen.x;
  float dropLen = line * (6.0 + 50.0 * hash(vec2(row, frame + 2.0)));
  float dropped = step(0.994 - 0.012 * w, hash(vec2(row, frame))) * step(dropAt, p.x) * step(p.x, dropAt + dropLen);
  float r = row - dropped;
  vec2 q = vec2(p.x - dx, (r + 0.5) * line);

  // Brightness: through the tape's bandwidth (a few taps across), then the set's peaking.
  float lumaStep = uScreen.x / mix(330.0, 150.0, w);
  float yy = 0.0, wide = 0.0;
  for (int i = -2; i <= 2; i++) {
    float k = 1.0 - abs(float(i)) * 0.3;
    yy += luma(camera(q + vec2(float(i) * lumaStep * 0.5, 0.0), r)) * k;
    wide += luma(camera(q + vec2(float(i) * lumaStep * 1.6, 0.0), r)) * k;
  }
  yy /= 3.2;
  wide /= 3.2;
  float detail = yy - wide;
  float y = yy + detail * (0.8 + 1.6 * w);
  // Ringing: the filter's echo of each edge, a few steps to the right, alternating, dying away.
  float prev = wide;
  for (int j = 1; j <= 3; j++) {
    float back = luma(camera(q - vec2(float(j) * lumaStep * 1.6, 0.0), r));
    y += (prev - back) * (mod(float(j), 2.0) < 0.5 ? 1.0 : -1.0) * pow(0.6, float(j)) * (0.3 + 0.9 * w);
    prev = back;
  }

  // Colour: narrow (wide taps), late (to the right), averaged with the line above.
  float chromaStep = uScreen.x / mix(60.0, 28.0, w);
  float delay = chromaStep * (0.3 + 0.7 * w);
  vec2 iq = vec2(0.0);
  for (int i = 0; i < 5; i++) {
    float x = q.x - delay + (float(i) - 2.0) * chromaStep * 0.3;
    iq += toYiq(camera(vec2(x, q.y), r)).yz + toYiq(camera(vec2(x, q.y - line), r - 1.0)).yz;
  }
  iq /= 10.0;
  // The subcarrier, and what the set mistakes on it: false colour from fine detail, dots from colour.
  float period = uScreen.x / 188.0;
  float phase = 2.0 * PI * q.x / period + PI * (row + frame);
  iq += detail * vec2(cos(phase), sin(phase)) * (0.5 + 1.5 * w);
  y += dot(iq, vec2(cos(phase), sin(phase))) * (0.08 + 0.2 * w);
  // Colour noise, in streaks; hiss in the brightness (more where the camera's turned up its gain).
  iq += (vec2(smoothNoise(q.x, chromaStep * 0.6, row + frame * 3.0), smoothNoise(q.x, chromaStep * 0.6, row + frame * 3.0 + 9.0)) - 0.5) * (0.06 + 0.16 * w);
  y += (smoothNoise(q.x, lumaStep * 0.7, row * 1.7 + frame) - 0.5) * (0.05 + 0.08 * w) * gainNow;
  // The hue, turned by timing errors: drifting slowly, more in some bands of lines than others.
  float phaseError = w * (0.35 * (smoothNoise(t, 3.0, 11.0) - 0.5) + 0.8 * (smoothNoise(row, 30.0, floor(t * 0.5)) - 0.5));
  iq = rot(iq, phaseError);
  // A dropout's start flashes white (the FM carrier lost); the tracking band's all noise, and its colour
  // lost (the set's colour killer gives up where it can't find the burst).
  y = mix(y, 1.0, dropped * step(p.x, dropAt + line * 3.0) * 0.8);
  float snow = hash(floor(p / vec2(line * 0.4, line)) + frame * 0.37);
  y = mix(y, snow, tracking * 0.65 + head * 0.4);
  iq *= 1.0 - max(tracking, head) * 0.8;
  return vec3(y, iq);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uScreen.y - gl_FragCoord.y);
  float t = uTime;
  float w = uWear;
  float H = uScreen.y;
  float line = uLine;
  // The scene's average (the smallest mip): the camera's gain chases it; and the tube's high voltage
  // sags under a bright picture, so it grows a little (blooms) as it brightens.
  float avg = luma(textureLod(uVideo, vec2(0.5), 16.0).rgb);
  // (Its gain has a ceiling: past it, the dark stays dark, and noisy.)
  gainNow = mix(1.0, clamp(0.4 / max(avg, 0.04), 0.75, 1.7), 0.4 + 0.6 * w);
  vec2 centre = uScreen * 0.5;
  p = centre + (p - centre) / (1.0 + avg * gainNow * 0.025 * (0.5 + w));

  // Glitch gear, now and then (more as it wears): the sync lost for a moment. Blocks of lines tear, the
  // colour lock slips.
  float slot = floor(t * 4.0);
  float burst = step(0.86 - 0.2 * w, hash(vec2(slot, 1.0)));
  float bstep = floor(t * 15.0);
  // A distorted vertical sync. Worn tape, or glitch gear, mangles the pulse that tells the set where a
  // field starts; the set's vertical oscillator triggers on the wrong edge, partway down, and starts
  // drawing again from there, its horizontal timing knocked out of step: the screen splits. It sits, wandering a little, for a few seconds; and now and then, the oscillator running
  // free, the split rolls up the screen and off the top. The raster (scanlines, mask) stays put.
  vec2 onGlass = p;
  float spell = floor(t / 5.0);
  float since = mod(t, 5.0);
  // (In about one spell in twenty, new; one in five, worn through: a tear a minute and a half or so.)
  float tearOn = step(0.96 - 0.16 * w, hash(vec2(spell, 21.0)));
  float rollsUp = step(0.7 - 0.15 * w, hash(vec2(spell, 23.0)));
  // (Rolling, it hunts: hesitating, slipping, catching up.)
  float climb = since / 5.0 + 0.06 * (smoothNoise(t, 1.3, spell) - 0.5);
  float seamY = mix(H * (0.2 + 0.65 * hash(vec2(spell, 22.0))) + H * 0.03 * (smoothNoise(t, 0.4, spell + 9.0) - 0.5),
    H * (1.05 - 1.2 * climb), rollsUp);
  // The two halves don't line up: the lower one is shifted sideways. And between them, the band where
  // the set's timing is pulled from one to the other, the picture's stretched, like a face printed on
  // rubber: a thin strip of it, at the split, drawn out down the band and sheared across from the upper
  // half's position to the lower one's.
  // (Each one its own thickness, mostly thin, now and then up to an eighth of the screen.)
  float band = H * 0.12 * mix(0.08, 1.0, pow(hash(vec2(spell, 24.0)), 1.6)) * (0.85 + 0.15 * smoothNoise(t, 0.8, spell + 3.0));
  float strip = line * (1.5 + 2.0 * hash(vec2(spell, 26.0)));
  float shift = (hash(vec2(spell, 25.0)) < 0.5 ? -1.0 : 1.0) * uScreen.x * (0.04 + 0.08 * hash(vec2(spell, 27.0)) + 0.06 * w);
  // Some snap out of sync and back; others drift: the set's hold pulling it slowly out of step, and
  // slowly back in, correcting itself. (The ones that roll always snap.)
  float drifts = step(0.5, hash(vec2(spell, 28.0))) * (1.0 - rollsUp);
  float inStep = smoothstep(0.0, 1.4, since) * smoothstep(5.0, 3.4, since);
  float env = mix(1.0, inStep * inStep * (3.0 - 2.0 * inStep), drifts);
  band = max(band * env, 0.5);
  shift *= env;
  float fromSeam = p.y - seamY;
  float into = tearOn * step(0.0, fromSeam);
  float pull = clamp(fromSeam / band, 0.0, 1.0);
  float srcY = fromSeam < band ? seamY + pull * strip : p.y - band + strip;
  // (A little give in the rubber: the shear eases in and out, and wobbles as the set hunts.)
  float tearX = into * (shift * smoothstep(0.0, 1.0, pull) + (1.0 - pull) * pull * line * 6.0 * sin(t * 7.0 + fromSeam * 0.05));
  p.y = mix(p.y, srcY, into);
  float row = floor(p.y / line);
  float chunk = floor(p.y / (line * mix(2.0, 10.0, hash(vec2(bstep, 5.0)))));
  float torn = burst * step(0.55, hash(vec2(chunk, bstep))) * (hash(vec2(chunk, bstep + 1.0)) - 0.5) * uScreen.x * 0.2;
  // Sync bending: the line's own brightness (its average, across) drags its start.
  float lineLight = luma(textureLod(uVideo, uvOf(vec2(uScreen.x * 0.5, (row + 0.5) * line)), 7.0).rgb) * gainNow;
  float bend = lineLight * line * (0.5 + 6.0 * w) + torn + tearX;

  vec3 s = signalAt(p, row, bend);
  float y = s.x;
  vec2 iq = s.yz;
  // CCD smear: the column's overflow, pale.
  y += smearAt(p.x) * (0.15 + 0.85 * w);

  // The set's colour (and contrast) turned up, more as it wears; or, from glitch gear, a colouriser
  // painting by brightness instead.
  y = clamp((y - 0.06 - 0.06 * w) * (1.2 + 0.35 * w), 0.0, 1.2);
  iq *= 1.6 + 1.6 * w;
  float on = smoothstep(0.02, 0.2, y);
  vec3 col;
  if (uPalette == 1) {
    col = mix(vec3(0.38, 0.04, 1.0) * y * 1.6, vec3(1.0, 0.6, 1.0), smoothstep(0.72, 1.0, y));
  } else if (uPalette == 2) {
    vec3 ice = mix(vec3(0.02, 0.08, 0.95), vec3(0.05, 0.9, 1.0), smoothstep(0.25, 0.7, y));
    col = mix(ice * y * 1.6, vec3(0.85, 1.0, 1.0), smoothstep(0.82, 1.0, y));
  } else if (uPalette == 3) {
    col = mix(vec3(1.0, 0.03, 0.62), vec3(0.2, 1.0, 0.3), smoothstep(0.38, 0.62, y)) * on * (0.6 + 0.6 * y);
  } else if (uPalette == 4) {
    // (Round the wheel two or three times from dark to light, so a face's few shades are many colours.)
    float bands = 10.0 + 6.0 * w;
    col = hsv(floor(fract(y * (2.0 + w) + t * 0.05) * bands) / bands, 1.0, on * (0.7 + 0.4 * y));
  } else {
    col = fromYiq(vec3(y, iq));
  }
  if (burst > 0.5) {
    // (The colour lock slipping: the hue thrown round; and the gear's channels crossed.)
    col = fromYiq(vec3(luma(col), rot(toYiq(col).yz, (hash(vec2(bstep, 12.0)) - 0.5) * 5.0)));
    if (hash(vec2(chunk, bstep + 3.0)) > 0.75) col = col.gbr;
  }
  col = pow(clamp(col, 0.0, 1.0), vec3(1.1 + 0.35 * w));

  // 5. The tube. The beam draws each line as a soft stripe, wider where it's bright (more current, a
  //    fatter spot): the scanlines between close up in the light. It lands on a shadow mask: a dot of red,
  //    green and blue phosphor a line high, every other row of them shifted half, which is all there is
  //    to see with your face to the glass. The glass itself glows round what's bright (halation: light
  //    scattering inside it).
  float lum = clamp(luma(col), 0.0, 1.0);
  float cell = line;
  float glassRow = floor(onGlass.y / line);
  float sub = fract((onGlass.x + mod(glassRow, 2.0) * cell * 0.5) / cell) * 3.0;
  int k = int(sub);
  float across = fract(sub) - 0.5;
  float down = fract(onGlass.y / line) - 0.5;
  float size = mix(0.3, 0.58, lum);
  float dotLight = exp(-(across * across) / (size * size * 0.7) - (down * down) / (size * size * 2.2));
  float lit = k == 0 ? col.r : k == 1 ? col.g : col.b;
  // (Balanced so white's white: green's the strongest to the eye, blue the weakest.)
  vec3 phosphor = k == 0 ? vec3(1.1, 0.16, 0.12) : k == 1 ? vec3(0.1, 0.7, 0.16) : vec3(0.2, 0.28, 1.3);
  vec3 outc = phosphor * lit * dotLight * 3.2 + col * (0.02 + 0.2 * lum * lum);
  // (The mask greys what it lets through: the colour's pushed back.)
  outc = mix(vec3(luma(outc)), outc, 1.35 + 0.4 * w);
  vec3 glass = textureLod(uVideo, uvOf(p), 5.0).rgb * gainNow;
  vec3 tint = uPalette == 0 ? glass : clamp(col / max(lum, 0.08), 0.0, 3.0) * luma(glass);
  outc += max(tint - 0.5, 0.0) * (0.3 + 0.7 * w);
  // Filmed off the set, as the photos were: the camera's shutter and the tube's refresh not quite in
  // step, a darker band drifts slowly down.
  outc *= 1.0 - (0.08 + 0.2 * w) * exp(-pow((onGlass.y / H - fract(t * 0.07)) * 6.0, 2.0));
  outc += (hash(gl_FragCoord.xy + fract(t * 7.3) * 91.0) - 0.5) * (0.03 + 0.04 * w);
  vec2 v = onGlass / uScreen - 0.5;
  outc *= 1.0 - dot(v, v) * 1.1;
  o = vec4(clamp(outc, 0.0, 1.0), 1.0);
}
`;
/** Draws on `canvas`, or null where WebGL2 isn't to be had. */
export function createRenderer(canvas: HTMLCanvasElement): Renderer | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
  if (!gl) return null;
  const compile = (type: number, text: string): WebGLShader => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  let program: WebGLProgram;
  try {
    program = gl.createProgram()!;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, SCREEN));
    gl.bindAttribLocation(program, 0, 'a');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'program');
  } catch (e) {
    console.error(e);
    return null;
  }

  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // The camera's two latest frames (the newest, and the one before: an interlaced frame's two fields),
  // mipmapped (the smallest level, the scene's average).
  const videoTexture = (): WebGLTexture => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  let current = videoTexture();
  let previous = videoTexture();

  const u = Object.fromEntries(
    ['uVideo', 'uPrev', 'uCrop', 'uScreen', 'uMirror', 'uLine', 'uTime', 'uWear', 'uPalette'].map((n) => [
      n,
      gl.getUniformLocation(program, n),
    ]),
  );
  let width = 1;
  let height = 1;
  let hasFrame = false;

  return {
    resize: (w, h) => {
      width = canvas.width = Math.max(1, Math.round(w));
      height = canvas.height = Math.max(1, Math.round(h));
    },
    draw: (video, view, newFrame) => {
      if (newFrame && video.readyState >= video.HAVE_CURRENT_DATA) {
        [current, previous] = [previous, current];
        gl.bindTexture(gl.TEXTURE_2D, current);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, video);
        gl.generateMipmap(gl.TEXTURE_2D);
        // (The first: both fields the same.)
        if (!hasFrame) {
          gl.bindTexture(gl.TEXTURE_2D, previous);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, video);
          gl.generateMipmap(gl.TEXTURE_2D);
        }
        hasFrame = true;
      }
      if (!hasFrame) return;
      const c = cover(video.videoWidth, video.videoHeight, width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, width, height);
      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, current);
      gl.uniform1i(u.uVideo, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, previous);
      gl.uniform1i(u.uPrev, 1);
      gl.uniform4f(u.uCrop, c.x, c.y, c.w, c.h);
      gl.uniform2f(u.uScreen, width, height);
      gl.uniform1i(u.uMirror, view.mirror ? 1 : 0);
      gl.uniform1f(u.uLine, view.line);
      gl.uniform1f(u.uTime, view.time);
      gl.uniform1f(u.uWear, view.wear);
      gl.uniform1i(u.uPalette, view.palette);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}
