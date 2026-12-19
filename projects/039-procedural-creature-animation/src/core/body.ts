import type { Spine } from "./spine";
import { add, fromAngle, type Vec2 } from "./vec";

/**
 * The creature's silhouette as one closed polygon, built by offsetting each
 * spine joint sideways by its width and capping the head and tail with
 * half-circles. Because it is recomputed from the joints every frame, the skin
 * stretches and bends with the body without any authored frames.
 *
 * Point order: head cap (right side, round the snout, to the left side), down
 * the left flank, tail cap, back up the right flank.
 */
export function bodyOutline(spine: Spine, profile: readonly number[], capPoints = 6): Vec2[] {
  if (profile.length !== spine.size) throw new RangeError(`profile has ${profile.length} widths for ${spine.size} joints`);
  const n = spine.size;
  const edge = (i: number, side: 1 | -1): Vec2 =>
    add(spine.joints[i]!, fromAngle(spine.tangentAt(i) + (side * Math.PI) / 2, profile[i]!));
  const cap = (i: number, start: number): Vec2[] =>
    Array.from({ length: capPoints + 1 }, (_, k) => add(spine.joints[i]!, fromAngle(start + (Math.PI * k) / capPoints, profile[i]!)));

  const points = cap(0, spine.tangentAt(0) - Math.PI / 2);
  for (let i = 1; i < n - 1; i++) points.push(edge(i, 1));
  points.push(...cap(n - 1, spine.tangentAt(n - 1) + Math.PI / 2));
  for (let i = n - 2; i >= 1; i--) points.push(edge(i, -1));
  return points;
}

/** Shoelace area, positive for this module's winding in y-down coordinates. */
export function polygonArea(points: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}
