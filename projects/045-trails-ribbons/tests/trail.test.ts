import { describe, expect, it } from "vitest";
import { distance, Trail, vec, type Vec2 } from "../src/core";

const config = { lifetime: 1, minSpacing: 10, maxSamples: 8 };
const trail = (): Trail<Vec2> => new Trail(config, distance);

describe("Trail", () => {
  it("keeps a live head on the emitter but only commits samples minSpacing apart", () => {
    const t = trail();
    t.emit(vec(0, 0), 0);
    t.emit(vec(3, 0), 0.1);
    t.emit(vec(6, 0), 0.2); // still within 10 of the committed (0,0): replaces the head
    expect(t.points(0.2).map((p) => p.value.x)).toEqual([0, 6]);
    t.emit(vec(12, 0), 0.3); // 12 from the committed sample: the head freezes at 6, a new head starts
    expect(t.points(0.3).map((p) => p.value.x)).toEqual([0, 6, 12]);
    t.emit(vec(14, 0), 0.4); // within 10 of the committed 6: the head follows
    expect(t.points(0.4).map((p) => p.value.x)).toEqual([0, 6, 14]);
  });

  it("reports life from 0 at the head to 1 at expiry", () => {
    const t = trail();
    t.emit(vec(0, 0), 0);
    t.emit(vec(20, 0), 0.5);
    expect(t.points(0.5).map((p) => p.life)).toEqual([0.5, 0]);
  });

  it("prunes samples once they reach the lifetime", () => {
    const t = trail();
    t.emit(vec(0, 0), 0);
    t.emit(vec(20, 0), 0.4);
    t.prune(0.99);
    expect(t.length).toBe(2);
    t.prune(1);
    expect(t.length).toBe(1);
    t.prune(1.41);
    expect(t.isEmpty).toBe(true);
  });

  it("caps memory at maxSamples by dropping the oldest", () => {
    const t = trail();
    for (let i = 0; i < 20; i++) t.emit(vec(i * 20, 0), i * 0.01);
    expect(t.length).toBe(config.maxSamples);
    expect(t.points(0.2)[0]!.value.x).toBe(12 * 20);
  });

  it("rejects time going backwards and invalid config", () => {
    const t = trail();
    t.emit(vec(0, 0), 1);
    expect(() => t.emit(vec(1, 0), 0.5)).toThrow(RangeError);
    expect(() => new Trail({ ...config, lifetime: 0 }, distance)).toThrow(RangeError);
    expect(() => new Trail({ ...config, maxSamples: 1 }, distance)).toThrow(RangeError);
    expect(() => new Trail({ ...config, minSpacing: -1 }, distance)).toThrow(RangeError);
  });
});
