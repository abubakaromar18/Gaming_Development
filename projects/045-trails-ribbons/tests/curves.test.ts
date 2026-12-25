import { describe, expect, it } from "vitest";
import { constant, fadeOut, holdThenFade, pointedHead } from "../src/core";

describe("life curves", () => {
  it("fadeOut is full at the head, zero at the tail, and clamps out-of-range life", () => {
    const f = fadeOut(2);
    expect([f(0), f(0.5), f(1), f(1.5), f(-1)]).toEqual([1, 0.25, 0, 0, 1]);
  });

  it("holdThenFade stays at 1 until the hold point, then falls linearly", () => {
    const f = holdThenFade(0.6);
    expect([f(0), f(0.6), f(0.8), f(1)].map((v) => +v.toFixed(6))).toEqual([1, 1, 0.5, 0]);
  });

  it("pointedHead rises over the attack, peaks, then fades", () => {
    const f = pointedHead(0.1, 1);
    expect([f(0), f(0.05), f(0.1), f(0.55), f(1)].map((v) => +v.toFixed(6))).toEqual([0, 0.5, 1, 0.5, 0]);
  });

  it("constant ignores life", () => {
    expect([constant(0.3)(0), constant(0.3)(1)]).toEqual([0.3, 0.3]);
  });
});
