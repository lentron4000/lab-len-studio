// Len Studio Lab — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
//
// The lab's navigation, shared by its experiments: a burger beside the experiment's name opens a drawer
// from the left with every project in the lab, one plain list. An experiment with things of its own
// (images, cameras, controls) keeps them in a panel from the right, opened by a button top right. One
// is open at a time. At the drawer's foot, as on len.studio: the Len logo (to the main site), the light
// and dark toggle, and Instagram.

import { applyColorScheme, isDark, onThemeChange, setDark } from './theme';

/** The drawer's foot (the Len logo, the light and dark toggle, Instagram): put away for now. */
const SHOW_FOOT = false;

/** The lab's projects, as the lab's build publishes them (/projects/index.json; see scripts/lab-manifest.mjs). */
export interface Manifest {
  current: string;
  groups: { name: string; projects: Project[] }[];
}

export interface Project {
  path: string;
  title: string;
  summary: string;
  /** Ways into it: each a query or path relative to the project's URL ("" is the project itself). */
  variations: { title: string; href: string }[];
}

/** A project's URL (or one of its variations'). */
export const urlOf = (path: string, href = ''): string => `/${path}/${href}`;

let loading: Promise<Manifest | null> | null = null;

/** The lab's projects (fetched once), or null where there's no lab to be had (a page opened from disk). */
export function loadManifest(): Promise<Manifest | null> {
  loading ??= fetch('/projects/index.json')
    .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : null))
    .catch(() => null);
  return loading;
}

/**
 * Renders every project in the lab into `view`, all at once in the lab's order: each group's name, then
 * its projects, each with its one line (its summary) under its name (no levels to go up and down). A
 * project with more than one way in has those listed under it. Where you are (this page's project, or its variation) is
 * marked, and choosing it calls `stay` (closing the drawer) rather than reloading the page.
 */
export function renderProjects(
  view: HTMLElement,
  manifest: Manifest,
  opts: { here: string; current?: string; stay: () => void; extra?: HTMLElement },
): void {
  let list = el('ul', 'nav');
  const row = (title: string, href: string, isHere: boolean, sub = false, detail = ''): void => {
    const li = el('li', [isHere && 'active', sub && 'sub'].filter(Boolean).join(' '));
    const a = el('a');
    a.href = href;
    const name = el('span', 'name', title);
    // Where you are: its row highlighted (lab-nav.css), and aria-current for screen readers.
    if (isHere) {
      a.setAttribute('aria-current', 'page');
      a.addEventListener('click', (e) => {
        e.preventDefault();
        opts.stay();
      });
    }
    a.append(name);
    // What it is, in a line, under its name.
    if (detail) a.append(el('span', 'detail', detail));
    li.append(a);
    // This project's own things (its images, say), under its line in its row.
    if (isHere && opts.extra) li.append(opts.extra);
    list.append(li);
  };
  // (No heading: the drawer itself is labelled Projects, for screen readers.)
  const parts: HTMLElement[] = [];
  for (const g of manifest.groups) {
    if (g.projects.length === 0) continue;
    // Each group: its name, a label (not a link), then its projects.
    list = el('ul', 'nav');
    parts.push(el('h3', 'group', g.name), list);
    for (const p of g.projects) {
      const ours = p.path === opts.here;
      if (p.variations.length > 1) {
        row(p.title, urlOf(p.path), false, false, p.summary);
        for (const v of p.variations) row(v.title, urlOf(p.path, v.href), ours && v.href === opts.current, true);
      } else {
        row(p.title, urlOf(p.path, p.variations[0]?.href), ours, false, p.summary);
      }
    }
  }
  view.replaceChildren(...parts);
}

export interface Drawers {
  /** Opens or closes the lab's list (the other closes). */
  nav: (open: boolean) => void;
  /** Opens or closes the experiment's own panel, if it has one (the other closes). */
  panel: (open: boolean) => void;
  /** Closes whichever is open. */
  close: () => void;
  /** Whether either is open. */
  readonly open: boolean;
}

/**
 * Wires up the page's drawers: the burger (#menu) and the lab's list (#drawer, rendered into #nav-view),
 * and, where the page has them, the panel button (#panel-toggle) and its panel (#panel). The burger shows
 * once the lab's list is in (there's none in a page opened from disk). `onPanel` hears the panel open and
 * close, for an experiment to bring its contents up to date.
 */
export function attachDrawers(opts: {
  here: string;
  current?: string;
  onPanel?: (open: boolean) => void;
  /**
   * The experiment follows light and dark itself (onThemeChange, in shared/theme.ts), its looks setting
   * their own color-scheme. Otherwise the toggle sets the page's.
   */
  ownTheme?: boolean;
  /** The experiment's own things, shown in its row of the list, under its line (in place of a panel). */
  extra?: HTMLElement;
  /** The right-hand panel and its button, where the page's ids for them aren't #panel and #panel-toggle. */
  panelId?: string;
  toggleId?: string;
}): Drawers {
  const body = document.body;
  const menu = document.getElementById('menu') as HTMLButtonElement;
  const drawer = document.getElementById('drawer') as HTMLElement;
  const view = document.getElementById('nav-view') as HTMLElement;
  const toggle = document.getElementById(opts.toggleId ?? 'panel-toggle') as HTMLButtonElement | null;
  const panel = document.getElementById(opts.panelId ?? 'panel') as HTMLElement | null;

  const set = (which: 'nav' | 'panel', open: boolean): void => {
    const navOpen = which === 'nav' && open;
    const panelOpen = which === 'panel' && open && !!panel;
    const panelWas = body.classList.contains('panel-open');
    body.classList.toggle('drawer-open', navOpen);
    menu.setAttribute('aria-expanded', String(navOpen));
    drawer.inert = !navOpen;
    if (panel && toggle) {
      body.classList.toggle('panel-open', panelOpen);
      toggle.setAttribute('aria-expanded', String(panelOpen));
      panel.inert = !panelOpen;
      if (panelOpen !== panelWas) opts.onPanel?.(panelOpen);
    }
    if (navOpen) view.querySelector<HTMLElement>('.active a, .nav a')?.focus({ preventScroll: true });
  };
  const drawers: Drawers = {
    nav: (open) => set('nav', open),
    panel: (open) => set('panel', open),
    close: () => set('nav', false),
    get open() {
      return body.classList.contains('drawer-open') || body.classList.contains('panel-open');
    },
  };

  if (!opts.ownTheme) applyColorScheme();
  if (SHOW_FOOT) drawer.append(foot());

  menu.hidden = true;
  void loadManifest().then((m) => {
    if (!m) return;
    renderProjects(view, m, { here: opts.here, current: opts.current, stay: drawers.close, extra: opts.extra });
    menu.hidden = false;
  });
  menu.addEventListener('click', () => drawers.nav(!body.classList.contains('drawer-open')));
  attachShortcuts();
  toggle?.addEventListener('click', () => drawers.panel(!body.classList.contains('panel-open')));
  return drawers;
}

/** The Len wordmark (as len.studio's public/len-base.svg), in the colour of the text around it. */
const LEN_PATHS = [
  'M0 30V0H25.7316V14.75H58.2981V30H0Z',
  'M66.82 30V0H123.108V8.0921H92.5515V10.7368H122.404V18.8289H92.5515V21.9079H124.012V30H66.82Z',
  'M132.978 30V0H167.555L175.495 26.0526V0H196V30H161.524L153.483 3.9079V30H132.978Z',
];
/** Instagram's glyph, as on len.studio (components/Socials.tsx). */
const INSTAGRAM_PATH =
  'M15.5069 9.63867C11.106 9.63867 7.55625 13.1455 7.55625 17.4932C7.55625 21.8408 11.106 25.3477 15.5069 25.3477C19.9078 25.3477 23.4576 21.8408 23.4576 17.4932C23.4576 13.1455 19.9078 9.63867 15.5069 9.63867ZM15.5069 22.5996C12.6629 22.5996 10.3379 20.3096 10.3379 17.4932C10.3379 14.6768 12.656 12.3867 15.5069 12.3867C18.3578 12.3867 20.6759 14.6768 20.6759 17.4932C20.6759 20.3096 18.3509 22.5996 15.5069 22.5996ZM25.6373 9.31738C25.6373 10.3359 24.8069 11.1494 23.7828 11.1494C22.7518 11.1494 21.9284 10.3291 21.9284 9.31738C21.9284 8.30566 22.7587 7.48535 23.7828 7.48535C24.8069 7.48535 25.6373 8.30566 25.6373 9.31738ZM30.9031 11.1768C30.7855 8.72266 30.2181 6.54883 28.3982 4.75781C26.5853 2.9668 24.3848 2.40625 21.9007 2.2832C19.3404 2.13965 11.6665 2.13965 9.10625 2.2832C6.62902 2.39941 4.42857 2.95996 2.60871 4.75098C0.788841 6.54199 0.22835 8.71582 0.103796 11.1699C-0.0415161 13.6992 -0.0415161 21.2803 0.103796 23.8096C0.22143 26.2637 0.788841 28.4375 2.60871 30.2285C4.42857 32.0195 6.6221 32.5801 9.10625 32.7031C11.6665 32.8467 19.3404 32.8467 21.9007 32.7031C24.3848 32.5869 26.5853 32.0264 28.3982 30.2285C30.2112 28.4375 30.7786 26.2637 30.9031 23.8096C31.0484 21.2803 31.0484 13.7061 30.9031 11.1768ZM27.5955 26.5234C27.0558 27.8633 26.0109 28.8955 24.6478 29.4355C22.6065 30.2354 17.7627 30.0508 15.5069 30.0508C13.2511 30.0508 8.40045 30.2285 6.36607 29.4355C5.00982 28.9023 3.96496 27.8701 3.41831 26.5234C2.60871 24.5068 2.79554 19.7217 2.79554 17.4932C2.79554 15.2646 2.61563 10.4727 3.41831 8.46289C3.95804 7.12305 5.0029 6.09082 6.36607 5.55078C8.40737 4.75098 13.2511 4.93555 15.5069 4.93555C17.7627 4.93555 22.6134 4.75781 24.6478 5.55078C26.004 6.08398 27.0489 7.11621 27.5955 8.46289C28.4051 10.4795 28.2183 15.2646 28.2183 17.4932C28.2183 19.7217 28.4051 24.5137 27.5955 26.5234Z';

const SVG = 'http://www.w3.org/2000/svg';
function svg(viewBox: string, paths: string[]): SVGSVGElement {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', viewBox);
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('focusable', 'false');
  for (const d of paths) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', d);
    s.append(p);
  }
  return s;
}
function outLink(className: string, href: string, label: string): HTMLAnchorElement {
  const a = el('a', className);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.setAttribute('aria-label', label);
  return a;
}

/** The drawer's foot: the Len logo (to len.studio), the light and dark toggle, and Instagram. */
function foot(): HTMLElement {
  const row = el('div', 'lab-foot');
  const len = outLink('lab-len', 'https://len.studio', 'Len Studio (opens in a new tab)');
  len.append(svg('0 0 196 30', LEN_PATHS));
  // A ring and its centre: black and white by day, green and night green in the dark (as on len.studio).
  const toggle = el('button', 'theme-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-label', 'Dark mode');
  toggle.append(el('span'));
  const show = (dark: boolean): void => toggle.setAttribute('aria-pressed', String(dark));
  show(isDark());
  onThemeChange(show);
  toggle.addEventListener('click', () => setDark(!isDark()));
  const insta = outLink(
    'lab-insta',
    'https://www.instagram.com/_len.studio/',
    'Len Studio on Instagram (opens in a new tab)',
  );
  insta.append(svg('0 0 31 35', [INSTAGRAM_PATH]));
  row.append(len, toggle, insta);
  return row;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

/**
 * The page's shortcuts, bottom left, where it has them: its button (#shortcuts-toggle) opens and closes
 * the menu of its keys (#shortcuts), as does ?; Escape, a click elsewhere, or choosing a row that does
 * something, closes it.
 */
function attachShortcuts(): void {
  const toggle = document.getElementById('shortcuts-toggle');
  const menu = document.getElementById('shortcuts');
  if (!toggle || !menu) return;
  const set = (open: boolean): void => {
    menu.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', () => set(menu.hidden));
  menu.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button')) set(false);
  });
  window.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !(e.target as HTMLElement).closest('.shortcuts')) set(false);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') set(false);
    else if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)) set(menu.hidden);
  });
}

/** Whether a key's going into a field (not a shortcut). */
function isTyping(t: EventTarget | null): boolean {
  return (
    t instanceof HTMLTextAreaElement ||
    t instanceof HTMLSelectElement ||
    (t instanceof HTMLInputElement && !['range', 'radio', 'checkbox', 'button'].includes(t.type))
  );
}
