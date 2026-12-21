import { distance, lerpVec, type Vec2 } from "../core";

/** A closed polyline walked at constant speed; `sample(d)` is pure, so patrols replay exactly. */
export class PatrolPath {
  private readonly cumulative: number[] = [0];
  readonly length: number;

  constructor(readonly waypoints: readonly Vec2[]) {
    if (waypoints.length < 2) throw new RangeError("a patrol needs at least 2 waypoints");
    let total = 0;
    for (let i = 0; i < waypoints.length; i++) {
      total += distance(waypoints[i]!, waypoints[(i + 1) % waypoints.length]!);
      this.cumulative.push(total);
    }
    if (total === 0) throw new RangeError("patrol waypoints must not all coincide");
    this.length = total;
  }

  /** Position and travel direction (atan2 angle) at distance `d` along the loop. */
  sample(d: number): { position: Vec2; heading: number } {
    const s = ((d % this.length) + this.length) % this.length;
    let leg = 0;
    while (leg < this.waypoints.length - 1 && this.cumulative[leg + 1]! <= s) leg++;
    const a = this.waypoints[leg]!;
    const b = this.waypoints[(leg + 1) % this.waypoints.length]!;
    const legLength = this.cumulative[leg + 1]! - this.cumulative[leg]!;
    const t = legLength > 0 ? (s - this.cumulative[leg]!) / legLength : 0;
    return { position: lerpVec(a, b, t), heading: Math.atan2(b.y - a.y, b.x - a.x) };
  }
}
