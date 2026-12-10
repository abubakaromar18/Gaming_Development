import { describe, expect, it } from "vitest";
import { DrawList, lerpAngle, lerpWrapped, mulberry32, Pool, wrap, wrappedDelta, wrappedDistanceSq } from "../../src/engine";

describe("Pool", () => {
  it("hands out preallocated items up to capacity, then undefined", () => {
    let created = 0;
    const pool = new Pool(2, () => ({ id: created++ }));
    const a = pool.acquire();
    const b = pool.acquire();
    expect(pool.acquire()).toBeUndefined();
    expect(created).toBe(2);
    expect(pool.activeCount).toBe(2);
    pool.release(a!);
    expect(pool.acquire()).toBe(a);
    expect(b).toBeDefined();
  });

  it("allows releasing while iterating and rejects double or foreign releases", () => {
    const resets: number[] = [];
    const pool = new Pool(4, () => ({ v: 0 }), (item) => resets.push(item.v));
    for (let i = 0; i < 4; i++) pool.acquire()!.v = i;
    pool.forEachActive((item) => {
      if (item.v % 2 === 0) pool.release(item);
    });
    expect(pool.activeCount).toBe(2);
    expect(resets).toEqual([0, 2]);
    const visited: number[] = [];
    pool.forEachActive((item) => visited.push(item.v));
    expect(visited).toEqual([1, 3]);
    const one = pool.acquire()!;
    pool.release(one);
    expect(() => pool.release(one)).toThrow(/twice/);
    expect(() => pool.release({ v: 9 })).toThrow(/does not belong/);
    pool.releaseAll();
    expect(pool.activeCount).toBe(0);
  });
});

describe("DrawList", () => {
  it("sorts by layer while keeping submission order within a layer", () => {
    const draw = new DrawList();
    draw.layer(2).text("top", 0, 0);
    draw.layer(0).clear("#000").text("bg-text", 0, 0);
    draw.layer(1).circle(0, 0, 1, { color: "#fff" });
    draw.layer(2).text("top2", 0, 0);
    const kinds = draw.commands().map((c) => (c.kind === "text" ? c.text : c.kind));
    expect(kinds).toEqual(["clear", "bg-text", "circle", "top", "top2"]);
    draw.reset();
    expect(draw.length).toBe(0);
  });
});

describe("wrap-around math", () => {
  it("wraps coordinates and measures the short way around", () => {
    expect(wrap(-1, 100)).toBe(99);
    expect(wrap(205, 100)).toBe(5);
    expect(wrappedDelta(95, 5, 100)).toBe(10);
    expect(wrappedDelta(5, 95, 100)).toBe(-10);
    expect(wrappedDistanceSq(1, 1, 99, 99, 100, 100)).toBeCloseTo(8);
  });

  it("snaps interpolation across an edge instead of streaking", () => {
    expect(lerpWrapped(10, 20, 0.5, 100)).toBe(15);
    expect(lerpWrapped(99, 1, 0.5, 100)).toBe(1);
    expect(lerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5)).toBeCloseTo(Math.PI);
  });

  it("seeded RNG is reproducible", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
