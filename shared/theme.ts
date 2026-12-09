// Len Studio Lab — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.
//
// Light or dark: dark, until the toggle in the lab's drawer (as len.studio's) picks one, which is then
// kept (in this browser, under the same key as the main site's). The system's setting isn't followed.
// An experiment either lets this set its page's color-scheme (its colours are light-dark()), or follows
// it itself (onThemeChange).

const KEY = 'theme';
const listeners = new Set<(dark: boolean) => void>();
let applying = false;
/** The choice, for this page, where storage isn't allowed. */
let picked: 'light' | 'dark' | null = null;

/** The choice made with the toggle, if one has been. */
function chosen(): 'light' | 'dark' | null {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : picked;
  } catch {
    return picked;
  }
}

/** Whether the lab is dark: as chosen, or else dark. */
export function isDark(): boolean {
  return chosen() !== 'light';
}

/** Hears the lab go light or dark (the toggle). */
export function onThemeChange(listener: (dark: boolean) => void): void {
  listeners.add(listener);
}

const changed = (): void => {
  if (applying) document.documentElement.style.colorScheme = chosen() ?? '';
  for (const l of listeners) l(isDark());
};

/** Sets the page's color-scheme from the choice (none chosen: the stylesheet's, dark). */
export function applyColorScheme(): void {
  applying = true;
  document.documentElement.style.colorScheme = chosen() ?? '';
}

/** Picks light or dark, and keeps it; the colours ease across for a moment (as on len.studio). */
export function setDark(dark: boolean): void {
  const root = document.documentElement;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    root.classList.add('theme-transition');
    window.setTimeout(() => root.classList.remove('theme-transition'), 400);
  }
  picked = dark ? 'dark' : 'light';
  try {
    localStorage.setItem(KEY, dark ? 'dark' : 'light');
  } catch {
    // (Not kept, where storage isn't allowed: it still applies to this page.)
  }
  changed();
}
