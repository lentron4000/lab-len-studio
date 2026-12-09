import { describe, expect, it } from 'vitest';
import { arpNote } from '../src/arp';

const run = (notes: number[], mode: Parameters<typeof arpNote>[1], steps: number) =>
  Array.from({ length: steps }, (_, i) => arpNote(notes, mode, i));

describe('arpNote', () => {
  it('plays the keys in the order they went down, by default', () => {
    expect(run([64, 60, 67], 'order', 6)).toEqual([64, 60, 67, 64, 60, 67]);
  });

  it('plays up and down by pitch, whatever order the keys went down in', () => {
    expect(run([64, 60, 67], 'up', 6)).toEqual([60, 64, 67, 60, 64, 67]);
    expect(run([64, 60, 67], 'down', 4)).toEqual([67, 64, 60, 67]);
  });

  it('goes up then down without repeating the ends', () => {
    expect(run([60, 64, 67, 72], 'up-down', 8)).toEqual([60, 64, 67, 72, 67, 64, 60, 64]);
    expect(run([60], 'up-down', 3)).toEqual([60, 60, 60]);
  });

  it('picks only from the notes held at random', () => {
    for (const n of run([60, 63], 'random', 20)) expect([60, 63]).toContain(n);
  });
});
