import { haversine } from '@railprint/railnet';

/**
 * The point on segment a→b closest to p, as [lon, lat] and its distance in
 * metres, or undefined when that point is an end of the segment. Uses a local
 * flat projection, fine for the few hundred metres of a station.
 */
export function projectOnSegment(
  p: [number, number],
  a: [number, number],
  b: [number, number],
): { point: [number, number]; distance: number } | undefined {
  const k = Math.cos((p[1] * Math.PI) / 180);
  const ax = (a[0] - p[0]) * k;
  const ay = a[1] - p[1];
  const dx = (b[0] - a[0]) * k;
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (!len2) return undefined;
  const t = -(ax * dx + ay * dy) / len2;
  if (t <= 0 || t >= 1) return undefined;
  const point: [number, number] = [a[0] + t * (b[0] - a[0]), a[1] + t * dy];
  return { point, distance: haversine(p[0], p[1], point[0], point[1]) };
}
