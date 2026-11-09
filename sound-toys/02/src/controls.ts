// Sound Toy — Copyright (c) 2026 Lenny Ford, Len Studio (https://len.studio)
// SPDX-License-Identifier: MIT.

/**
 * A control: something in the drawer that a knob, fader, pad or key on a MIDI controller can be mapped
 * to. A range is set from 0 to 1 (a knob); a button is pressed (a pad); a toggle is pressed to flip it.
 */
export interface Control {
  id: string;
  label: string;
  group: string;
  kind: 'range' | 'button' | 'toggle';
  /** A range's setting, 0 to 1. */
  value?: () => number;
  set?: (v: number) => void;
  /** A toggle's state. */
  on?: () => boolean;
  /** A button's or toggle's press. */
  press?: () => void;
  /** What it's set to, in words, beside it. */
  text?: () => string;
}
