// Recontexturalizers — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
import '../../../shared/fonts.css';
import '../../../shared/controls.css';
import '../../../shared/lab-nav.css';
import { attachDrawers } from '../../../shared/lab-nav';
import { createRenderer, type View } from './render';

/**
 * The camera, live, on a broken TV: a worn tape (or a cheap security camera's), through analog glitch
 * gear, on an old set, your face up against its glass (see render.ts). The Wear slider takes it further
 * gone; Colour (C) steps through its colours. Nothing leaves the page: the video is only drawn, never
 * recorded or sent.
 */
const HERE = 'recontexturalizers/02';

const display = byId<HTMLCanvasElement>('view');
const video = byId<HTMLVideoElement>('video');
const slider = byId<HTMLInputElement>('wear');
const readout = byId<HTMLOutputElement>('wear-out');
const paletteButton = byId<HTMLButtonElement>('palette');
const camerasList = byId<HTMLUListElement>('cameras');
const startButton = byId<HTMLButtonElement>('start-camera');
const startNote = byId<HTMLParagraphElement>('start-note');
const notice = byId<HTMLParagraphElement>('notice');

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id) as T | null;
  if (!el) throw new Error(`Recontexturalizers: #${id} is missing`);
  return el;
}

const renderer = createRenderer(display);

// ---- How it's shown: how worn, its colours, mirrored or not.

/** How worn, 0 to 1 (the slider's 0 to 100). */
let wear = Number(slider.value) / 100;
/** Its lines (CSS px apart): from 4, new, to 9, worn through. */
const lineOf = (w: number): number => 4 + 5 * w;
/** Its colours: the camera's, or by brightness (render.ts). */
const PALETTES = ['Camera', 'Violet', 'Ice', 'Acid', 'Rainbow'] as const;
let palette = 0;
/** Mirrored, as a camera facing you should be (M flips it). */
let mirror = true;

function setWear(w: number): void {
  wear = Math.min(1, Math.max(0, w));
  slider.value = String(Math.round(wear * 100));
  readout.textContent = `${Math.round(wear * 100)}%`;
}
slider.addEventListener('input', () => setWear(Number(slider.value) / 100));
setWear(wear);

function stepPalette(): void {
  palette = (palette + 1) % PALETTES.length;
  paletteButton.textContent = PALETTES[palette];
  say(PALETTES[palette]);
}
paletteButton.addEventListener('click', () => {
  paletteButton.blur();
  stepPalette();
});

function view(): View {
  const dpr = window.devicePixelRatio || 1;
  return {
    time: performance.now() / 1000,
    mirror,
    wear,
    line: Math.round(lineOf(wear) * dpr),
    palette,
  };
}

// ---- Drawing: every frame (it moves by itself), the camera's frames taken a few a second, unevenly.

let newFrame = false;
const knowsFrames = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
function onVideoFrame(): void {
  newFrame = true;
  video.requestVideoFrameCallback(onVideoFrame);
}
if (knowsFrames) video.requestVideoFrameCallback(onVideoFrame);

/**
 * A cheap camera's: a frame every 60 to 160 ms, unevenly, and now and then a stall of up to half a second;
 * fewer, and stalling more, as it wears.
 */
let nextTake = 0;
function takes(now: number): boolean {
  if (now < nextTake) return false;
  const stall = Math.random() < 0.04 + 0.08 * wear;
  nextTake = now + (stall ? 250 + Math.random() * (300 + 500 * wear) : (60 + Math.random() * 100) * (1 + wear));
  return true;
}

function frame(): void {
  requestAnimationFrame(frame);
  if (!stream || !renderer) return;
  const fresh = (knowsFrames ? newFrame : true) && takes(performance.now());
  renderer.draw(video, view(), fresh);
  if (fresh) newFrame = false;
}
requestAnimationFrame(frame);

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  renderer?.resize(window.innerWidth * dpr, window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

// ---- The camera.

let stream: MediaStream | null = null;
/** The camera in use (its device id), to mark it in the panel. */
let cameraId: string | null = null;

/** The camera last chosen, remembered for next time (in this browser only). */
const CHOSEN = 'recontexturalizer-02:camera';
function chosen(): string | null {
  try {
    return localStorage.getItem(CHOSEN);
  } catch {
    return null;
  }
}
function choose(id: string): void {
  try {
    localStorage.setItem(CHOSEN, id);
  } catch {
    // (Not remembered, then.)
  }
}

/** The camera's light, top right: green while it's on, red while it's off. */
function showCameraOn(on: boolean): void {
  const dot = document.getElementById('camera-dot');
  dot?.toggleAttribute('data-on', on);
  if (dot) dot.title = on ? 'Camera on' : 'Camera off';
  const off = document.getElementById('camera-off');
  if (off) off.hidden = !on;
}

function stopCamera(): void {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  showCameraOn(false);
}

/** Why the camera couldn't be had, in words. */
function reason(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Camera access was turned down. Allow it for this page in your browser’s settings, then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found.';
  if (name === 'NotReadableError') return 'The camera couldn’t be started: another app may be using it.';
  return 'The camera couldn’t be started.';
}

/** Back to the start, saying why. */
function showStart(why: string): void {
  stopCamera();
  document.body.classList.remove('live');
  startNote.textContent = why;
  startButton.textContent = 'Try again';
}

/** Starts the camera (that one, or the one facing you), in place of any running. */
async function startCamera(id: string | null = chosen()): Promise<void> {
  if (!renderer) return;
  if (!navigator.mediaDevices?.getUserMedia) {
    showStart('The camera needs a secure (https) page, in a browser that allows it.');
    return;
  }
  startButton.disabled = true;
  // (Some devices can't open a second camera while one's on: the old one stops first.)
  stopCamera();
  try {
    const next = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(id ? { deviceId: { exact: id } } : { facingMode: 'user' }),
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
    stream = next;
    showCameraOn(true);
    video.srcObject = next;
    await video.play();
    const track = next.getVideoTracks()[0];
    const settings = track.getSettings();
    cameraId = settings.deviceId ?? null;
    // A camera facing away isn't a mirror.
    mirror = settings.facingMode !== 'environment';
    track.addEventListener('ended', () => {
      if (stream === next) showCameraOn(false);
      if (stream === next) showStart('The camera stopped.');
    });
    document.body.classList.add('live');
    void listCameras();
    if (cameraId) choose(cameraId);
  } catch (e) {
    // The camera remembered from last time, gone: the one facing you, instead.
    const name = e instanceof DOMException ? e.name : '';
    if (id && (name === 'OverconstrainedError' || name === 'NotFoundError')) {
      startButton.disabled = false;
      return startCamera(null);
    }
    showStart(reason(e));
  } finally {
    startButton.disabled = false;
  }
}
startButton.addEventListener('click', () => void startCamera());

/** The cameras there are (named, once the camera's been allowed; before, often not even listed). */
async function cameras(): Promise<MediaDeviceInfo[]> {
  const devices = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
  return devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
}

/**
 * The cameras, in the panel: the one on marked; choosing another switches to it. (Before starting, where
 * the browser already names them, choosing one starts it.)
 */
async function listCameras(): Promise<void> {
  const list = stream ? await cameras() : (await cameras()).filter((d) => d.label);
  camerasList.replaceChildren(
    ...list.map((d, i) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      // (Its name and, if it's the one on, the dot, on one line.)
      const name = document.createElement('span');
      name.textContent = d.label || `Camera ${i + 1}`;
      b.append(name);
      const here = d.deviceId === cameraId;
      if (here) {
        li.className = 'active';
        b.setAttribute('aria-current', 'true');
        const dot = document.createElement('span');
        dot.className = 'here';
        dot.setAttribute('aria-hidden', 'true');
        name.append(dot);
      }
      b.addEventListener('click', () => {
        setDrawer(false);
        if (!here || !stream) void startCamera(d.deviceId);
      });
      li.append(b);
      return li;
    }),
  );
}
navigator.mediaDevices?.addEventListener('devicechange', () => void listCameras());
void listCameras();

// (Never started on its own, even where it's been allowed before: every visit asks, with the button.)

// In the panel, under the cameras: the camera off, back to the start (its light out).
const cameraOff = byId<HTMLButtonElement>('camera-off');
cameraOff.addEventListener('click', () => {
  setDrawer(false);
  stopCamera();
  cameraId = null;
  document.body.classList.remove('live');
  startNote.textContent = 'The camera’s picture stays on this device: nothing is recorded, sent or saved.';
  startButton.textContent = 'Start camera';
  void listCameras();
});


// ---- The drawers: the lab's projects (the burger), and the cameras (the panel, top right).
const drawers = attachDrawers({ here: HERE });
/** The cameras' panel opened, or whichever drawer's open closed. */
const setDrawer = (open: boolean): void => (open ? drawers.panel(true) : drawers.close());
display.addEventListener('pointerdown', () => drawers.close());

let noticeTimer = 0;
function say(text: string): void {
  notice.textContent = text;
  notice.classList.add('shown');
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => notice.classList.remove('shown'), 4000);
}

// ---- The controls (and cursor) fade after IDLE_MS without the pointer moving; a key brings them back too.
const IDLE_MS = 3000;
let idleTimer = 0;
function wake(): void {
  document.body.classList.remove('idle');
  window.clearTimeout(idleTimer);
  idleTimer = window.setTimeout(() => {
    // (Not while the slider's being dragged.)
    if (slider.matches(':active')) return wake();
    document.body.classList.add('idle');
  }, IDLE_MS);
}
for (const type of ['pointermove', 'pointerdown', 'keydown'] as const) window.addEventListener(type, wake);
wake();


window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  // ↑ and ↓: more worn, and less (held, repeating).
  if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
    e.preventDefault();
    if (document.body.classList.contains('live')) setWear(wear + (e.code === 'ArrowUp' ? 0.05 : -0.05));
    return;
  }
  if (e.repeat) return;
  if (e.code === 'Escape') return setDrawer(false);
  if (e.code === 'KeyF') {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  } else if (e.code === 'KeyC') stepPalette();
  else if (e.code === 'KeyM') {
    mirror = !mirror;
    say(mirror ? 'Mirrored' : 'Not mirrored');
  }
});

if (!renderer) {
  showStart('This browser can’t draw the picture (it needs WebGL2).');
  startButton.hidden = true;
}
