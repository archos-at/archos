import { describe, expect, test } from 'bun:test';
import { CAMERA, outside, project, Space } from './section-space';

describe('the perspective', () => {
  test('the cut keeps its true size', () => {
    const [x, h] = project([3.4, 6.46, 0]);
    expect(x).toBeCloseTo(3.4, 9);
    expect(h).toBeCloseTo(6.46, 9);
  });

  test('depth draws a point towards the vanishing point', () => {
    const [x, h] = project([20, 0, CAMERA.distance]);
    expect(x).toBeCloseTo((20 + CAMERA.x) / 2, 9);
    expect(h).toBeCloseTo(CAMERA.h / 2, 9);
  });
});

describe('hidden lines', () => {
  const square = [[0, 0], [2, 0], [2, 2], [0, 2]] as [number, number][];

  test('a line through a shape keeps only its stretches outside', () => {
    const kept = outside([-1, 1], [3, 1], square);
    expect(kept.map(([a, b]) => [a, b].map((t) => Math.round(t * 100) / 100))).toEqual([[0, 0.25], [0.75, 1]]);
  });

  test('a shape laid over earlier lines hides what is behind it and keeps its own outline', () => {
    const space = new Space();
    space.stroke('line', [[-1, 1], [3, 1]]);
    space.stroke('thin', [[0, 0], [2, 0]]);
    space.hide(square);
    const lengths = space.lines().map(({ ink, a, b }) => [ink, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 100) / 100]);
    expect(lengths).toEqual([['line', 1], ['line', 1], ['thin', 2]]);
  });
});
