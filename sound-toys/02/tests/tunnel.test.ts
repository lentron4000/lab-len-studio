import { describe, expect, it } from 'vitest';
import { BEAT, beatsBetween } from '../src/kick';
import { BAND, FAR, PER_BEAT, Tunnel, Wall, project } from '../src/tunnel';

const R0 = 150;
const REACH = 800;

/** A tunnel after kicks on every beat from 0 up to (not including) `until`. */
function kicked(until: number): Tunnel {
  const t = new Tunnel();
  for (let k = 0; k * BEAT < until; k++) t.kick(k * BEAT);
  return t;
}

describe('tunnel', () => {
  it('draws the vanishing point at the middle, and nearer points further out', () => {
    expect(project(FAR, R0)).toBe(0);
    expect(project(1, R0)).toBeGreaterThan(project(2, R0));
  });

  it('grows a band from nothing at the vanishing point', () => {
    const [ring] = kicked(0.01).rings(0.01, R0, REACH);
    expect(ring.inner).toBe(0);
    expect(ring.outer).toBeLessThan(1);
  });

  it('makes each ring and the gap beside it about the same, relative to their radius', () => {
    // (Out past the pinch at the vanishing point, which squeezes the smallest rings.)
    const now = 33.83 * BEAT; // most of a beat after a kick
    const rings = kicked(now)
      .rings(now, R0, REACH)
      .filter((r) => r.inner > R0 / 4);
    expect(rings.length).toBeGreaterThan(2);
    for (let i = 1; i < rings.length; i++) {
      const ring = rings[i].outer / rings[i].inner;
      const gap = rings[i - 1].inner / rings[i].outer;
      expect(ring / gap).toBeGreaterThan(0.75);
      expect(ring / gap).toBeLessThan(1.33);
    }
  });

  it('travels at a steady speed, a band and a gap each beat', () => {
    const t = kicked(0.01);
    expect(t.camera(0.1) - t.camera(0)).toBeCloseTo(t.camera(0.6) - t.camera(0.5));
    expect(t.camera(BEAT) - t.camera(0)).toBeCloseTo(2 * BAND);
  });

  it('keeps gaps between the bands of steady kicks', () => {
    for (const now of [3.0, 3.3, 6.1, 20.05]) {
      const rings = kicked(now).rings(now, R0, REACH);
      expect(rings.length).toBeGreaterThan(2);
      for (let i = 1; i < rings.length; i++) expect(rings[i - 1].inner).toBeGreaterThan(rings[i].outer);
    }
    expect(PER_BEAT).toBeGreaterThan(BAND);
  });
});

describe('beatsBetween', () => {
  it('lists each beat once across back-to-back windows', () => {
    const a = beatsBetween(1, 0.6, 1, 1.7);
    const b = beatsBetween(1, 0.6, 1.7, 2.9);
    expect(a.map((t) => +t.toFixed(3))).toEqual([1, 1.6]);
    expect(b.map((t) => +t.toFixed(3))).toEqual([2.2, 2.8]);
  });
});

describe('reversing', () => {
  it('slows to a stop and runs back, laying new rings behind you that travel away', () => {
    const t = kicked(10);
    t.rings(10, R0, REACH);
    t.reverse(10);
    const before = t.camera(10);
    t.rings(10.5, R0, REACH);
    expect(t.camera(10.5)).toBeGreaterThan(before); // still coasting forwards, slowing
    t.rings(14, R0, REACH);
    expect(t.camera(14.1)).toBeLessThan(t.camera(14)); // now going back
    t.kick(14, BAND);
    const behind = t.rings(14, R0, REACH)[0];
    const later = t.rings(15, R0, REACH)[0];
    expect(later.far).toBeGreaterThan(behind.far); // moving away from you
  });
});

describe('Wall', () => {
  it('remembers when each stretch was laid, by where it is, whichever end it was laid at', () => {
    const w = new Wall();
    w.lay(10, 1, true);
    w.lay(12, 3, true);
    expect(w.timeAt(11, 0)).toBeCloseTo(2);
    w.lay(9, 5, false); // laid behind you, going back
    expect(w.timeAt(9, 0)).toBe(5);
    expect(w.timeAt(12, 0)).toBe(3);
    w.lay(11, 7, true); // forwards again: replaces what was beyond
    expect(w.timeAt(12, 0)).toBe(7);
  });
});

describe('filling between kicks', () => {
  it('lays thin rings closer together at full speed, a full gap apart, either way', () => {
    const t = new Tunnel();
    t.kick(0, 0);
    for (let now = 0; now < 8; now += 1 / 60) {
      t.fill(now, 0);
      t.rings(now, R0, Infinity);
    }
    let rings = t.rings(8, R0, Infinity);
    expect(t.camera(BEAT) - t.camera(0)).toBeCloseTo(2 * BAND); // still full speed
    for (let i = 1; i < rings.length; i++) expect(rings[i].near - rings[i - 1].near).toBeCloseTo(BAND, 1);
    t.reverse(8);
    for (let now = 8; now < 20; now += 1 / 60) {
      t.fill(now, 0.1 * BAND);
      t.rings(now, R0, Infinity);
    }
    rings = t.rings(20, R0, Infinity).filter((r) => r.near > 0);
    expect(rings.length).toBeGreaterThan(5);
    for (let i = 1; i < rings.length; i++) expect(rings[i].near - rings[i - 1].far).toBeCloseTo(BAND, 1);
  });
});

describe('firing rings', () => {
  it('lays a ring per note, however close together, never merging', () => {
    const t = new Tunnel();
    for (let i = 0; i < 12; i++) {
      const now = i * 0.06; // quicker than the bands are long
      t.fire(now, BAND);
      t.rings(now, R0, Infinity);
    }
    const rings = t.rings(3, R0, Infinity);
    expect(rings.length).toBe(12);
    for (let i = 1; i < rings.length; i++) expect(rings[i].near).toBeGreaterThan(rings[i - 1].far);
  });

  it('slots in among rings a kick laid a moment ahead', () => {
    const t = new Tunnel();
    t.kick(0.1, BAND);
    t.fire(0, BAND / 4);
    const rings = t.rings(2, R0, Infinity);
    expect(rings.length).toBe(2);
    expect(rings[1].near).toBeGreaterThan(rings[0].far);
  });
});

describe('echo', () => {
  it('a broken ring after the ring before it, without cutting it short', () => {
    const t = new Tunnel();
    t.fire(0, BAND);
    t.echo(0.05, BAND / 2, 0.3);
    const rings = t.rings(2, 100, Infinity);
    expect(rings.length).toBe(2);
    expect(rings[0].far - rings[0].near).toBeCloseTo(BAND);
    expect(rings[0].gap).toBe(0);
    expect(rings[1].gap).toBe(0.3);
    expect(rings[1].near).toBeGreaterThan(rings[0].far);
  });
});
