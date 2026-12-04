import { describe, expect, it } from "vitest";
import { levelSpec } from "../src/core/levels";
import { advanceSchedule, createSchedule, phaseRemaining, scheduleMode } from "../src/core/schedule";

describe("scatter/chase schedule", () => {
  it("follows level 1's 7/20/7/20/5/20/5 pattern, then chases forever", () => {
    const phases = levelSpec(1).schedule;
    const s = createSchedule();
    const flipsAt: number[] = [];
    const dt = 1 / 8; // exactly representable, so the flip times are exact
    for (let i = 1; i <= 8 * 120; i++) {
      if (advanceSchedule(s, phases, dt) > 0) flipsAt.push(i * dt);
    }
    expect(flipsAt).toEqual([7, 27, 34, 54, 59, 79, 84]);
    expect(scheduleMode(s)).toBe("chase");
    expect(phaseRemaining(s, phases)).toBe(Infinity);
  });

  it("starts in scatter", () => {
    expect(scheduleMode(createSchedule())).toBe("scatter");
  });

  it("counts every boundary a long step crosses", () => {
    const s = createSchedule();
    expect(advanceSchedule(s, [1, 1, 1], 2.5)).toBe(2);
    expect(scheduleMode(s)).toBe("scatter");
    expect(phaseRemaining(s, [1, 1, 1])).toBeCloseTo(0.5);
  });

  it("lets the 1/60 s scatter phase on level 2 flip twice inside one frame", () => {
    const phases = levelSpec(2).schedule;
    const s = { phase: 5, elapsed: 1033 - 0.01 };
    // chase → (1/60 s scatter) → chase: two flips that cancel out.
    expect(advanceSchedule(s, phases, 0.05)).toBe(2);
    expect(scheduleMode(s)).toBe("chase");
  });

  it("rejects negative or non-finite dt", () => {
    expect(() => advanceSchedule(createSchedule(), [1], -0.1)).toThrow(RangeError);
    expect(() => advanceSchedule(createSchedule(), [1], Number.NaN)).toThrow(RangeError);
  });
});
