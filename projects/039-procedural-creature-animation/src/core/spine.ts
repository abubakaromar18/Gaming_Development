import { angleOf, clamp, fromAngle, length, sub, wrapAngle, type Vec2 } from "./vec";

export interface SpineOptions {
  /** Distance between neighbouring joints. */
  readonly spacing: number;
  /** Largest angle, in radians, between one segment and the next. */
  readonly maxBend: number;
}

/**
 * A "follow the leader" chain: the body of every creature in this project.
 *
 * Only the head is driven. Each following joint is dragged toward the joint in
 * front of it and then placed exactly `spacing` away (the distance
 * constraint). Before placing it, the direction is clamped so the segment
 * never bends more than `maxBend` away from the segment ahead (the angle
 * constraint). The distance constraint gives the trailing, rope-like motion;
 * the angle constraint stops the body folding back through itself and keeps
 * the outline from pinching on tight turns.
 *
 * One forward pass per tick is enough: unlike FABRIK there is no fixed root
 * to satisfy, so the solve is exact and O(n).
 */
export class Spine {
  readonly joints: Vec2[];
  /** angles[i] is the forward direction of segment i, from joint i+1 to joint i. */
  private readonly angles: number[];

  constructor(
    count: number,
    head: Vec2,
    heading: number,
    readonly options: SpineOptions,
  ) {
    if (!Number.isInteger(count) || count < 2) throw new RangeError(`a spine needs at least 2 joints, got ${count}`);
    this.joints = Array.from({ length: count }, (_, i) => sub(head, fromAngle(heading, options.spacing * i)));
    this.angles = new Array<number>(count - 1).fill(wrapAngle(heading));
  }

  get size(): number {
    return this.joints.length;
  }

  get head(): Vec2 {
    return this.joints[0]!;
  }

  /** Forward direction of segment `i` (between joints i and i+1). */
  segmentAngle(i: number): number {
    return this.angles[i]!;
  }

  /** Forward direction of the body at joint `i`, averaging its two segments. */
  tangentAt(i: number): number {
    const last = this.angles.length - 1;
    if (i <= 0) return this.angles[0]!;
    if (i > last) return this.angles[last]!;
    const before = this.angles[i - 1]!;
    return wrapAngle(before + wrapAngle(this.angles[i]! - before) / 2);
  }

  /** Move the head to `head`, facing `heading`, and let the rest of the body follow. */
  follow(head: Vec2, heading: number): void {
    const { spacing, maxBend } = this.options;
    this.joints[0] = head;
    let reference = heading;
    for (let i = 1; i < this.joints.length; i++) {
      const leader = this.joints[i - 1]!;
      const offset = sub(leader, this.joints[i]!);
      // A joint sitting exactly on its leader has no direction; keep last tick's.
      const pulled = length(offset) > 1e-9 ? angleOf(offset) : this.angles[i - 1]!;
      const angle = wrapAngle(reference + clamp(wrapAngle(pulled - reference), -maxBend, maxBend));
      this.angles[i - 1] = angle;
      this.joints[i] = sub(leader, fromAngle(angle, spacing));
      reference = angle;
    }
  }
}
