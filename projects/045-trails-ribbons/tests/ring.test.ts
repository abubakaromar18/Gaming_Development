import { describe, expect, it } from "vitest";
import { RingBuffer } from "../src/core";

describe("RingBuffer", () => {
  it("keeps items oldest-first and evicts the oldest when full", () => {
    const ring = new RingBuffer<number>(3);
    expect([ring.push(1), ring.push(2), ring.push(3)]).toEqual([undefined, undefined, undefined]);
    expect(ring.push(4)).toBe(1);
    expect([...ring]).toEqual([2, 3, 4]);
    expect(ring.length).toBe(3);
  });

  it("indexes from either end and shifts across the wrap point", () => {
    const ring = new RingBuffer<string>(3);
    ["a", "b", "c", "d", "e"].forEach((s) => ring.push(s));
    expect([ring.at(0), ring.at(-1), ring.at(-2), ring.at(3)]).toEqual(["c", "e", "d", undefined]);
    expect(ring.shift()).toBe("c");
    ring.push("f");
    expect([...ring]).toEqual(["d", "e", "f"]);
  });

  it("replaces the newest item in place and clears", () => {
    const ring = new RingBuffer<number>(2);
    expect(() => ring.replaceLast(1)).toThrow(RangeError);
    ring.push(1);
    ring.push(2);
    ring.replaceLast(9);
    expect([...ring]).toEqual([1, 9]);
    ring.clear();
    expect(ring.length).toBe(0);
    expect(ring.shift()).toBeUndefined();
  });

  it("rejects invalid capacities", () => {
    expect(() => new RingBuffer(0)).toThrow(RangeError);
    expect(() => new RingBuffer(2.5)).toThrow(RangeError);
  });
});
