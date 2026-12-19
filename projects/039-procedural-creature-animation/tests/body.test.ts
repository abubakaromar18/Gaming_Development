import { describe, expect, it } from "vitest";
import { add, bodyOutline, distance, dot, fromAngle, polygonArea, SPECIES, Spine, sub, vec } from "../src/core";

describe("bodyOutline", () => {
  it("has two caps and two flanks", () => {
    const spine = new Spine(6, vec(0, 0), 0, { spacing: 10, maxBend: 0.5 });
    const outline = bodyOutline(spine, [4, 5, 5, 4, 3, 1], 6);
    expect(outline).toHaveLength(2 * 6 + 2 * 6 - 2);
    // Snout tip is one half-width ahead of the head joint.
    expect(outline[3]!.x).toBeCloseTo(4);
    expect(outline[3]!.y).toBeCloseTo(0);
  });

  it("offsets each flank point by its joint's half-width", () => {
    const spine = new Spine(5, vec(0, 0), 0.7, { spacing: 10, maxBend: 0.5 });
    const profile = [3, 6, 7, 5, 2];
    const outline = bodyOutline(spine, profile, 4);
    // Left flank for joints 1..3 follows the head cap's 5 points.
    for (let i = 1; i <= 3; i++) expect(distance(outline[4 + i]!, spine.joints[i]!)).toBeCloseTo(profile[i]!);
  });

  it("encloses a positive area close to length × average width", () => {
    const spine = new Spine(11, vec(0, 0), 0, { spacing: 10, maxBend: 0.5 });
    const area = polygonArea(bodyOutline(spine, new Array(11).fill(5)));
    expect(area).toBeGreaterThan(100 * 10);
    expect(area).toBeLessThan(100 * 10 + Math.PI * 25 + 1);
  });

  it("rejects a profile of the wrong length", () => {
    const spine = new Spine(4, vec(0, 0), 0, { spacing: 10, maxBend: 0.5 });
    expect(() => bodyOutline(spine, [1, 2, 3])).toThrow(RangeError);
  });

  it.each(SPECIES.map((s) => [s.name, s] as const))("%s: the inner flank never folds when coiled at maxBend", (_, spec) => {
    const n = spec.profile.length;
    const spine = new Spine(n, vec(0, 0), 0, { spacing: spec.spacing, maxBend: spec.maxBend });
    // Coil as tightly as the constraint allows by circling the head hard.
    let heading = 0;
    let head = vec(0, 0);
    for (let i = 0; i < n * 8; i++) {
      heading += spec.maxBend;
      head = add(head, fromAngle(heading, spec.spacing));
      spine.follow(head, heading);
    }
    // Increasing heading turns toward +normal, so that flank is the inside of
    // the coil. Walking down it, every point is further back than the last.
    for (let i = 1; i < n - 1; i++) {
      const inner = (k: number) => add(spine.joints[k]!, fromAngle(spine.tangentAt(k) + Math.PI / 2, spec.profile[k]!));
      expect(dot(sub(inner(i + 1), inner(i)), fromAngle(spine.tangentAt(i)))).toBeLessThan(0);
    }
  });
});
