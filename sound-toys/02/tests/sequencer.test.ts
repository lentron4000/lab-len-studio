import { describe, expect, it } from 'vitest';
import { Sequencer, STEPS, stepAt, stepsBetween } from '../src/engine/sequencer';

describe('sequencer', () => {
  it('steps on the grid, wrapping at sixteen', () => {
    expect(stepAt(0, 0, 0.25)).toBe(0);
    expect(stepAt(0.25 * 5, 0, 0.25)).toBe(5);
    expect(stepAt(0.25 * STEPS, 0, 0.25)).toBe(0);
    expect(stepsBetween(1, 0.25, 1, 1.6)).toEqual([1, 1.25, 1.5]);
  });

  it('plays the steps that are on, once each, only while there is a grid', () => {
    const ctx = { currentTime: 0 } as AudioContext;
    let grid: number | null = null;
    const hits: [string, number][] = [];
    const seq = new Sequencer(ctx, (v, t) => hits.push([v, t]), () => grid, () => 0.25, 0.12, 1000);
    seq.toggle('kick', 0);
    seq.toggle('kick', 4);
    seq.toggle('closed', 2);
    seq.tick();
    expect(hits).toEqual([]);
    grid = 0;
    for (let t = 0; t < 4.1; t += 0.025) {
      (ctx as { currentTime: number }).currentTime = t;
      seq.tick();
    }
    seq.dispose();
    expect(hits.filter(([v]) => v === 'kick').map(([, t]) => t)).toEqual([0, 1, 4]);
    expect(hits.filter(([v]) => v === 'closed').map(([, t]) => t)).toEqual([0.5]);
  });
});
