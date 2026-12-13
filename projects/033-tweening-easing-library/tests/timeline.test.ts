import { describe, expect, it, vi } from "vitest";
import { Timeline } from "../src/core/timeline";
import { Tween } from "../src/core/tween";

const box = () => ({ x: 0, y: 0, scale: 1 });

describe("Timeline placement", () => {
  it("sequences children by default and reports its duration", () => {
    const b = box();
    const tl = new Timeline().to(b, { x: 100 }, { duration: 1 }).to(b, { y: 50 }, { duration: 0.5 });
    expect(tl.duration).toBe(1.5);
    tl.render(1.25);
    expect(b).toEqual({ x: 100, y: 25, scale: 1 });
  });

  it("resolves every position form", () => {
    const b = box();
    const tl = new Timeline()
      .to(b, { x: 1 }, { duration: 1 }) // 0 → 1
      .to(b, { y: 1 }, { duration: 1 }, "<") // 0 → 1, parallel
      .to(b, { scale: 2 }, { duration: 1 }, "+=0.5") // 1.5 → 2.5
      .label("hit", "-=0.25") // 2.25
      .to(b, { x: 2 }, { duration: 1 }, ">-=0.5") // 2 → 3
      .to(b, { y: 2 }, { duration: 1 }, "<+=0.1") // 2.1 → 3.1
      .to(b, { scale: 3 }, { duration: 1 }, "hit+=1") // 3.25 → 4.25
      .to(b, { x: 3 }, { duration: 1 }, 10); // 10 → 11
    expect(tl.labelTime("hit")).toBe(2.25);
    expect(tl.duration).toBe(11);
    tl.render(0.5);
    expect(b).toEqual({ x: 0.5, y: 0.5, scale: 1 });
    tl.render(2);
    expect(b).toEqual({ x: 1, y: 1, scale: 1.5 });
    tl.render(3.75);
    expect(b.scale).toBeCloseTo(2.5, 10);
  });

  it("rejects bad positions and endless children", () => {
    const tl = new Timeline();
    expect(() => tl.add(new Tween(box(), { x: 1 }, { duration: 1 }), "-=1")).toThrow(/before the timeline/);
    expect(() => tl.add(new Tween(box(), { x: 1 }, { duration: 1 }), "nope")).toThrow(/unknown label/);
    expect(() => tl.add(new Tween(box(), { x: 1 }, { duration: 1 }), "+=x")).toThrow(/cannot parse/);
    expect(() => tl.add(new Tween(box(), { x: 1 }, { duration: 1 }), -2)).toThrow(RangeError);
    expect(() => tl.add(new Tween(box(), { x: 1 }, { duration: 1, repeat: Infinity }))).toThrow(/infinitely/);
    expect(() => tl.label("bad name")).toThrow(/invalid label/);
  });
});

describe("Timeline seeking", () => {
  it("shows the right value for sequential tweens on one property, in any seek order", () => {
    const b = box();
    const tl = new Timeline()
      .to(b, { x: 100 }, { duration: 1 })
      .to(b, { x: 0 }, { duration: 1 })
      .to(b, { x: 50 }, { duration: 1 });
    const expected = (t: number) => (t <= 1 ? 100 * t : t <= 2 ? 100 - 100 * (t - 1) : 50 * (t - 2));
    // Forward once so every tween captures its start, then scrub randomly.
    tl.render(3);
    for (const t of [2.5, 0.25, 1.5, 3, 0, 1.75, 0.9, 2.1]) {
      tl.render(t);
      expect(b.x, `t=${t}`).toBeCloseTo(expected(t), 9);
    }
  });

  it("jumping straight to the end still chains start values correctly", () => {
    const b = box();
    const tl = new Timeline().to(b, { x: 100 }, { duration: 1 }).to(b, { x: 40 }, { duration: 1 });
    tl.render(1.5);
    expect(b.x).toBe(70);
  });

  it("rewinds different properties that start later", () => {
    const b = box();
    const tl = new Timeline().to(b, { x: 10 }, { duration: 1 }).to(b, { y: 10 }, { duration: 1 });
    tl.render(2);
    tl.render(0.5);
    expect(b).toMatchObject({ x: 5, y: 0 });
  });

  it("nests timelines", () => {
    const b = box();
    const inner = new Timeline().to(b, { y: 10 }, { duration: 1 });
    const outer = new Timeline().to(b, { x: 10 }, { duration: 1 }).add(inner);
    outer.render(1.5);
    expect(b).toMatchObject({ x: 10, y: 5 });
  });

  it("yoyos and repeats as a unit", () => {
    const b = box();
    const tl = new Timeline({ repeat: 1, yoyo: true })
      .to(b, { x: 10 }, { duration: 1 })
      .to(b, { y: 10 }, { duration: 1 });
    expect(tl.totalDuration).toBe(4);
    tl.render(2.5); // second pass, reversed, halfway through the y tween
    expect(b).toMatchObject({ x: 10, y: 5 });
    tl.render(4);
    expect(b).toMatchObject({ x: 0, y: 0 });
  });

  it("waits out its own delay, then rewinds when seeked back into it", () => {
    const b = box();
    const tl = new Timeline({ delay: 1 }).to(b, { x: 10 }, { duration: 1 });
    expect(tl.totalDuration).toBe(2);
    tl.render(0.5);
    expect(b.x).toBe(0);
    tl.render(1.5);
    expect(b.x).toBe(5);
    tl.render(0.5);
    expect(b.x).toBe(0);
  });
});

describe("Timeline callbacks", () => {
  it("call() fires once when crossed forward, again after a rewind", () => {
    const fn = vi.fn();
    const tl = new Timeline().to(box(), { x: 1 }, { duration: 1 }).call(fn).to(box(), { x: 1 }, { duration: 1 });
    tl.render(0.9);
    expect(fn).not.toHaveBeenCalled();
    tl.render(1.1);
    tl.render(1.5);
    expect(fn).toHaveBeenCalledTimes(1);
    tl.render(0.5);
    tl.render(1.5);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("fires onComplete once at the end", () => {
    const onComplete = vi.fn();
    const tl = new Timeline({ onComplete }).to(box(), { x: 1 }, { duration: 1 });
    tl.render(0.5);
    tl.render(1);
    tl.render(2);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
