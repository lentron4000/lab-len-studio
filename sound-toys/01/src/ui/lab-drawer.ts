// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT. If you use or adapt this, credit "Sound Toy by Lenny Ford (len.studio)".
import { attachDrawers } from '../../../../shared/lab-nav';

/** This experiment's place in the lab (its folder). */
const HERE = 'sound-toys/01';

/** The variation this page is (as the lab lists them): its mode, by `?m=` (Party is `night` too). */
function currentVariation(search: string): string | undefined {
  const m = new URLSearchParams(search).get('m')?.toLowerCase() ?? '';
  if (m === '' || m === 'day') return '';
  if (m === 'night' || m === 'party') return '?m=party';
  if (m === 'len') return undefined; // (the master mode isn't listed)
  return `?m=${m}`;
}

/**
 * The lab's drawer: the burger beside the name opens it on every project in the lab, one plain list
 * (this one marked). Hidden where there's no lab (the single file, opened from disk).
 */
export function attachLabDrawer(canvas: HTMLElement): void {
  const drawers = attachDrawers({
    here: HERE,
    current: currentVariation(location.search),
    // (Its looks set their own color-scheme; it follows light and dark itself: see main.ts.)
    ownTheme: true,
    // Top right, the MIDI light opens MIDI, on the right (its own #panel is the controls').
    panelId: 'conn-panel',
    toggleId: 'conn-toggle',
  });
  canvas.addEventListener('pointerdown', () => {
    drawers.close();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') drawers.close();
  });
}
