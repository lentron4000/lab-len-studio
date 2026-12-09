import { describe, expect, it } from 'vitest';
import { FEEDBACK } from '../src/audio';
import { Echoes, echoesOf } from '../src/echoes';
import { ECHO_TIME } from '../src/kick';

describe('echoes', () => {
  it('none without the delay', () => {
    expect(echoesOf(1, 0.3, 0)).toEqual([]);
  });
  it('one a repeat, each thinner, as the level falls', () => {
    const e = echoesOf(1, 0.3, 1);
    expect(e.length).toBeGreaterThan(3);
    expect(e[0].t).toBeCloseTo(1 + ECHO_TIME);
    expect(e[1].t).toBeCloseTo(1 + 2 * ECHO_TIME);
    expect(e[0].length).toBeCloseTo(0.3 * 0.8);
    expect(e[1].length).toBeCloseTo(0.3 * 0.8 * Math.sqrt(FEEDBACK));
  });
  it('broken, more so as they fade', () => {
    const e = echoesOf(0, 0.3, 1);
    expect(e[0].gap).toBeGreaterThan(0);
    expect(e[1].gap).toBeGreaterThan(e[0].gap);
    expect(e[e.length - 1].gap).toBeLessThan(1);
  });
  it('more delay, more echoes', () => {
    expect(echoesOf(0, 0.3, 1).length).toBeGreaterThan(echoesOf(0, 0.3, 0.2).length);
  });
  it('laid in time order, when due', () => {
    const q = new Echoes();
    q.add(0, 0.3, 1);
    q.add(0.1, 0.3, 1);
    const laid: number[] = [];
    q.due(ECHO_TIME + 0.2, (e) => laid.push(e.t));
    expect(laid.map((t) => +t.toFixed(4))).toEqual([+ECHO_TIME.toFixed(4), +(ECHO_TIME + 0.1).toFixed(4)]);
  });
});
