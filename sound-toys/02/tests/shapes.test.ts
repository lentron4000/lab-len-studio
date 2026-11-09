import { describe, expect, it } from 'vitest';
import { MORPH, Morph, NEAREST, RIB, SAMPLES, SHAPES, outline, type Outline } from '../src/shapes';

/** The area inside an outline (shoelace; clockwise on screen is positive). */
const area = ({ x, y }: Outline): number => {
  let sum = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const j = (i + 1) % SAMPLES;
    sum += x[i] * y[j] - x[j] * y[i];
  }
  return sum / 2;
};
const dist = (o: Outline, i: number): number => Math.hypot(o.x[i], o.y[i]);
const distances = (o: Outline): number[] => [...o.x].map((_, i) => dist(o, i));

describe('shapes', () => {
  it('gives every shape the area of a unit circle', () => {
    for (const s of SHAPES) expect(area(outline(s))).toBeCloseTo(Math.PI, 2);
  });

  it('starts each at the top and spaces its points evenly round the edge', () => {
    for (const s of SHAPES) {
      const o = outline(s);
      expect(o.x[0]).toBeCloseTo(0);
      expect(o.y[0]).toBeLessThan(0);
      const steps = [...o.x].map((_, i) =>
        Math.hypot(o.x[(i + 1) % SAMPLES] - o.x[i], o.y[(i + 1) % SAMPLES] - o.y[i]),
      );
      expect(Math.max(...steps) / Math.min(...steps)).toBeLessThan(1.05);
    }
  });

  it('stands the square flat and points the triangle up, corners sharp', () => {
    const square = distances(outline('square'));
    expect(square[0]).toBeCloseTo(Math.sqrt(Math.PI) / 2); // the middle of the top side
    expect(Math.max(...square)).toBeCloseTo((Math.sqrt(Math.PI) / 2) * Math.SQRT2, 2); // a corner
    const triangle = distances(outline('triangle'));
    expect(triangle[0]).toBeCloseTo(Math.max(...triangle)); // the top corner
  });

  it('shapes the square like the window: the same area, a wall line at every corner', () => {
    for (const aspect of [16 / 9, 0.6]) {
      const o = outline('square', aspect);
      expect(area(o)).toBeCloseTo(Math.PI, 2);
      const b = Math.sqrt(Math.PI / (4 * aspect));
      expect(Math.max(...o.x) / Math.max(...o.y)).toBeCloseTo(aspect);
      // The corners land on wall lines.
      const corners = [...o.x].flatMap((x, i) =>
        Math.abs(Math.abs(x) - aspect * b) < 1e-9 && Math.abs(Math.abs(o.y[i]) - b) < 1e-9 ? [i] : [],
      );
      expect(corners).toHaveLength(4);
      for (const i of corners) expect(i % RIB).toBe(0);
    }
  });

  it('never comes nearer the middle than NEAREST, mid-morph or not', () => {
    const m = new Morph();
    for (const [a, b] of [
      ['square', 'triangle'],
      ['triangle', 'circle'],
      ['circle', 'square'],
    ] as const) {
      m.go(a, 0);
      m.go(b, MORPH);
      for (const t of [MORPH, MORPH * 1.25, MORPH * 1.5, MORPH * 1.75, MORPH * 2]) {
        expect(Math.min(...distances(m.at(t)))).toBeGreaterThan(NEAREST);
      }
    }
  });
});

describe('Morph', () => {
  it('blends smoothly from one shape to the next over a beat', () => {
    const m = new Morph();
    const circle = outline('circle');
    const square = outline('square');
    m.go('square', 10);
    expect(m.at(10).x[45]).toBeCloseTo(circle.x[45]);
    expect(m.at(10 + MORPH / 2).x[45]).toBeCloseTo((circle.x[45] + square.x[45]) / 2);
    expect(m.at(10 + MORPH).x[45]).toBeCloseTo(square.x[45]);
  });

  it('turns mid-morph from wherever it has got to, without a jump', () => {
    const m = new Morph();
    m.go('square', 0);
    const halfway = m.at(MORPH / 2).x[45];
    m.go('triangle', MORPH / 2);
    expect(m.at(MORPH / 2).x[45]).toBeCloseTo(halfway);
    expect(m.at(MORPH * 2).x[45]).toBeCloseTo(outline('triangle').x[45]);
  });

  it('can change shape at once, without a morph', () => {
    const m = new Morph();
    m.go('square', 0);
    m.set('triangle', MORPH / 2);
    expect(m.at(MORPH / 4).x[45]).toBeCloseTo((outline('circle').x[45] * 3 + outline('square').x[45]) / 4);
    expect(m.at(MORPH / 2).x[45]).toBeCloseTo(outline('triangle').x[45]);
  });

  it('remembers past shapes, for the wall laid down then', () => {
    const m = new Morph();
    m.go('square', 10);
    m.go('triangle', 20);
    expect(m.at(5).x[45]).toBeCloseTo(outline('circle').x[45]);
    expect(m.at(15).x[45]).toBeCloseTo(outline('square').x[45]);
    expect(m.at(25).x[45]).toBeCloseTo(outline('triangle').x[45]);
    m.forget(18);
    expect(m.at(15).x[45]).toBeCloseTo(outline('square').x[45]);
  });
});
