import { closestPointOnSegment, distance, sub, type Segment, type Vec2 } from "../core";

/**
 * Pushes a circle out of every segment it overlaps. The same segments that cast
 * shadows block movement, so what you can see past is exactly what you can walk
 * past.
 *
 * Each pass moves the centre along the shortest way out of each overlap; a few
 * passes settle corners where two walls push at once.
 */
export function resolveCircle(center: Vec2, radius: number, walls: readonly Segment[], passes = 4): Vec2 {
  let c = center;
  for (let pass = 0; pass < passes; pass++) {
    let moved = false;
    for (const w of walls) {
      const cp = closestPointOnSegment(c, w);
      const d = distance(c, cp);
      if (d >= radius) continue;
      let nx: number;
      let ny: number;
      if (d > 1e-9) {
        nx = (c.x - cp.x) / d;
        ny = (c.y - cp.y) / d;
      } else {
        // Centre exactly on the wall: leave along the wall's normal.
        const e = sub(w.b, w.a);
        const len = Math.hypot(e.x, e.y) || 1;
        nx = -e.y / len;
        ny = e.x / len;
      }
      c = { x: cp.x + nx * radius, y: cp.y + ny * radius };
      moved = true;
    }
    if (!moved) break;
  }
  return c;
}
