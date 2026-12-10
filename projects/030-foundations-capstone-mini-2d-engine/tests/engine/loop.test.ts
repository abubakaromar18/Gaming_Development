import { describe, expect, it } from "vitest";
import { FixedTimestepLoop } from "../../src/engine";

describe("FixedTimestepLoop", () => {
  it("runs one step per 1/60 s and carries the remainder as alpha", () => {
    const dts: number[] = [];
    const loop = new FixedTimestepLoop({ hz: 60 }, (dt) => dts.push(dt));
    const r = loop.advance(1.5 / 60);
    expect(r.steps).toBe(1);
    expect(r.alpha).toBeCloseTo(0.5);
    expect(dts).toEqual([1 / 60]);
    expect(loop.advance(0.5 / 60).steps).toBe(1);
  });

  it("runs several steps for a long frame and none for a short one", () => {
    let steps = 0;
    const loop = new FixedTimestepLoop({ hz: 60 }, () => steps++);
    expect(loop.advance(0.001).steps).toBe(0);
    expect(loop.advance(3 / 60).steps).toBe(3);
    expect(steps).toBe(3);
  });

  it("clamps very long frames to avoid the spiral of death", () => {
    const loop = new FixedTimestepLoop({ hz: 60, maxFrameSeconds: 0.1 }, () => {});
    const r = loop.advance(5);
    expect(r.steps).toBe(6);
    expect(r.droppedSeconds).toBeCloseTo(4.9);
  });

  it("rejects invalid configuration and frame times", () => {
    expect(() => new FixedTimestepLoop({ hz: 0 }, () => {})).toThrow(RangeError);
    expect(() => new FixedTimestepLoop({ hz: 60, maxFrameSeconds: 0 }, () => {})).toThrow(RangeError);
    const loop = new FixedTimestepLoop({ hz: 60 }, () => {});
    expect(() => loop.advance(-1)).toThrow(RangeError);
    expect(() => loop.advance(Number.NaN)).toThrow(RangeError);
  });
});
