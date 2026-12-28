/**
 * Field of view by line of sight.
 *
 * A hex is visible when a straight line from the viewer reaches it without
 * passing through an opaque hex. The target itself may be opaque: you see the
 * wall, just not what's behind it.
 */
import { hexLine, type Nudge } from "./fractional";
import { hexKey, type Hex } from "./hex";
import { range } from "./rings";

export type IsOpaque = (h: Hex) => boolean;

const NUDGES: readonly Nudge[] = [1, -1];

/**
 * True when nothing opaque stands strictly between `from` and `to`.
 *
 * A line that runs exactly along the edge between two hexes is tried with both
 * tie-breaking nudges, and the view counts as clear if either side is clear.
 * Without that, peeking past one corner would be blocked or allowed depending on
 * which way the rounding happened to fall.
 */
export function hasLineOfSight(from: Hex, to: Hex, isOpaque: IsOpaque): boolean {
  return NUDGES.some((nudge) => {
    const line = hexLine(from, to, nudge);
    for (let i = 1; i < line.length - 1; i++) if (isOpaque(line[i]!)) return false;
    return true;
  });
}

/**
 * Keys of every hex within `radius` that the viewer at `origin` can see.
 *
 * This casts one line per candidate hex, O(N³) for radius N. That's simple and
 * fine for the sight radii games use (around 10). Shadowcasting is the faster
 * alternative for large radii.
 */
export function fieldOfView(origin: Hex, radius: number, isOpaque: IsOpaque): Set<string> {
  const visible = new Set<string>();
  for (const h of range(origin, radius)) if (hasLineOfSight(origin, h, isOpaque)) visible.add(hexKey(h));
  return visible;
}
