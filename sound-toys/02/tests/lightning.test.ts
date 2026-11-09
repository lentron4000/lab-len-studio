import { describe, expect, it } from 'vitest';
import { STRIKE, bolt, flicker } from '../src/lightning';
import { FAR } from '../src/tunnel';

describe('lightning', () => {
  it('cracks from the vanishing point towards you, forks heading the same way', () => {
    const forks = bolt();
    expect(forks.length).toBeGreaterThanOrEqual(3);
    expect(forks[0].z[0]).toBeGreaterThan(FAR * 0.9);
    for (const { z } of forks) for (let i = 1; i < z.length; i++) expect(z[i]).toBeLessThan(z[i - 1]);
  });

  it('flashes, nearly goes out, flashes again in a new shape, then fades away', () => {
    expect(flicker(0.01)).toEqual({ a: 1, shape: 0 });
    expect(flicker(0.07).a).toBeLessThan(0.2);
    expect(flicker(0.12)).toMatchObject({ shape: 1 });
    expect(flicker(0.2).a).toBeGreaterThan(flicker(0.3).a);
    expect(flicker(STRIKE).a).toBe(0);
  });
});
