import { expect, test } from 'rstack/test';
import { fitFrame, growFrame } from '../src/index.ts';

test('fitFrame fits every point inside the padding', () => {
  const points: [number, number][] = [
    [94.7, 40.1],
    [109.5, 18.3],
    [121.5, 31.2],
    [116.4, 40.2],
  ];
  const frame = fitFrame(points, 1000, 40);
  for (const p of points) {
    const [x, y] = frame.projection(p)!;
    expect(x).toBeGreaterThanOrEqual(40 - 0.5);
    expect(x).toBeLessThanOrEqual(1000 - 40 + 0.5);
    expect(y).toBeGreaterThanOrEqual(40 - 0.5);
    expect(y).toBeLessThanOrEqual(frame.height - 40 + 0.5);
  }
  // The network is taller than wide here, so the height grows past the width.
  expect(frame.height).toBeGreaterThan(1000);
  expect(frame.view.pixelsPerDegree).toBeGreaterThan(0);
});

test('growFrame makes room for a box past the edges at the same scale', () => {
  const frame = fitFrame(
    [
      [100, 30],
      [120, 40],
    ],
    1000,
    40,
  );
  const grown = growFrame(frame, [-30, 10, 1100, frame.height - 50], 40);
  expect(grown.width).toBe(1000 + 70 + 140);
  expect(grown.height).toBe(frame.height + 30);
  const [x, y] = frame.projection([110, 35])!;
  const [gx, gy] = grown.projection([110, 35])!;
  expect(gx - x).toBeCloseTo(70);
  expect(gy - y).toBeCloseTo(30);
  expect(grown.view).toEqual(frame.view);
  // The original frame is left as it was.
  expect(frame.projection([110, 35])).toEqual([x, y]);
});
