import { describe, expect, it } from 'vitest';
import { BEAT } from '../src/kick';
import { MAX_BEND, SWEEP, bend, sideways } from '../src/path';
import { FAR, project } from '../src/tunnel';

describe('bend', () => {
  it('sweeps from left to right over 16 bars, then back', () => {
    expect(SWEEP).toBeCloseTo(16 * 4 * BEAT);
    expect(bend(0)).toBeCloseTo(-MAX_BEND);
    expect(bend(SWEEP / 2)).toBeCloseTo(0);
    expect(bend(SWEEP)).toBeCloseTo(MAX_BEND);
    expect(bend(2 * SWEEP)).toBeCloseTo(-MAX_BEND);
  });
});

describe('sideways', () => {
  it('keeps the near end of the tunnel in the middle, and swings the far end out', () => {
    expect(sideways(0, MAX_BEND, 100)).toBe(0);
    expect(sideways(4, MAX_BEND, 100)).toBeGreaterThan(sideways(2, MAX_BEND, 100));
  });

  it('turns the far tunnel out of sight round a full bend, but not a straight one', () => {
    // A cross-section pokes out past a nearer one when its centre has moved further than its radius shrank.
    const pokesOut = (z: number, k: number): boolean => {
      const near = z - 0.1;
      const moved = Math.abs(sideways(z, k, 100) - sideways(near, k, 100));
      return moved > project(near, 100) - project(z, 100);
    };
    expect(pokesOut(FAR - 1, MAX_BEND)).toBe(true);
    expect(pokesOut(1, MAX_BEND)).toBe(false);
    expect(pokesOut(FAR - 1, 0)).toBe(false);
  });
});
