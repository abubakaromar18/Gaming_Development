import { describe, expect, it, vi } from "vitest";
import { easings } from "../src/core/easing";
import { Tween } from "../src/core/tween";

const sprite = () => ({ x: 0, y: 10, alpha: 1, name: "hero" });

describe("Tween", () => {
  it("interpolates linearly by default and lands exactly on the target", () => {
    const s = sprite();
    const tween = new Tween(s, { x: 100 }, { duration: 2 });
    tween.render(0.5);
    expect(s.x).toBe(25);
    tween.render(2);
    expect(s.x).toBe(100);
    expect(s.y).toBe(10);
  });

  it("lands exactly on awkward float targets", () => {
    const s = { v: 0.1 };
    new Tween(s, { v: 0.7 }, { duration: 0.3 }).render(0.3);
    expect(s.v).toBe(0.7);
  });

  it("applies the easing to progress", () => {
    const s = sprite();
    const tween = new Tween(s, { x: 100 }, { duration: 1, ease: easings.quadIn });
    tween.render(0.5);
    expect(s.x).toBe(25);
  });

  it("is a seek: rendering any time gives the same result regardless of history", () => {
    const a = sprite();
    const b = sprite();
    const ta = new Tween(a, { x: 50, alpha: 0 }, { duration: 1, ease: easings.sineInOut });
    const tb = new Tween(b, { x: 50, alpha: 0 }, { duration: 1, ease: easings.sineInOut });
    for (let t = 0; t <= 0.7; t += 1 / 60) ta.render(t);
    ta.render(0.7);
    tb.render(0.7);
    expect(a).toEqual(b);
    ta.render(0.2);
    tb.render(0.2);
    expect(a).toEqual(b);
  });

  it("reads start values lazily when it starts, not when created", () => {
    const s = sprite();
    const tween = new Tween(s, { x: 100 }, { duration: 1, delay: 1 });
    s.x = 50; // something else moves the sprite before the delay ends
    tween.render(1.5);
    expect(s.x).toBe(75);
  });

  it("uses explicit from values when given", () => {
    const s = sprite();
    new Tween(s, { alpha: 1 }, { duration: 1, from: { alpha: 0 } }).render(0.25);
    expect(s.alpha).toBe(0.25);
  });

  it("restores the start pose when rewound before its delay", () => {
    const s = sprite();
    const tween = new Tween(s, { x: 100 }, { duration: 1, delay: 0.5 });
    tween.render(0.1);
    expect(s.x).toBe(0); // never started: does not touch the target
    tween.render(1.5);
    s.x = 999;
    tween.render(0.2);
    expect(s.x).toBe(0);
  });

  it("yoyo plays forward then back and ends at the start for an odd repeat", () => {
    const s = sprite();
    const tween = new Tween(s, { x: 100 }, { duration: 1, repeat: 1, yoyo: true });
    tween.render(0.5);
    expect(s.x).toBe(50);
    tween.render(1.25);
    expect(s.x).toBe(75);
    tween.render(2);
    expect(s.x).toBe(0);
  });

  it("fires start, repeat, and complete callbacks once per forward crossing", () => {
    const onStart = vi.fn();
    const onRepeat = vi.fn();
    const onComplete = vi.fn();
    const onUpdate = vi.fn();
    const tween = new Tween(sprite(), { x: 1 }, { duration: 1, repeat: 2, onStart, onRepeat, onComplete, onUpdate });
    for (let i = 0; i <= 40; i++) tween.render(i * 0.1);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onRepeat.mock.calls).toEqual([[1], [2]]);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledTimes(41);
    tween.render(-1);
    tween.render(5);
    expect(onStart).toHaveBeenCalledTimes(2);
    expect(onComplete).toHaveBeenCalledTimes(2);
  });

  it("passes target and eased progress to onUpdate", () => {
    const s = sprite();
    const onUpdate = vi.fn();
    new Tween(s, { x: 10 }, { duration: 1, ease: easings.quadIn, onUpdate }).render(0.5);
    expect(onUpdate).toHaveBeenCalledWith(s, 0.25);
  });

  it("release stops driving the given properties", () => {
    const s = sprite();
    const tween = new Tween(s, { x: 100, y: 100 }, { duration: 1 });
    expect(tween.release(["x"])).toBe(1);
    tween.render(1);
    expect(s).toMatchObject({ x: 0, y: 100 });
    expect(tween.properties).toEqual(["y"]);
  });

  it("validates eagerly", () => {
    expect(() => new Tween(sprite(), {}, { duration: 1 })).toThrow(/at least one/);
    expect(() => new Tween(sprite(), { x: Number.NaN }, { duration: 1 })).toThrow(TypeError);
    // @ts-expect-error: "name" is a string property, which the types reject too.
    expect(() => new Tween(sprite(), { name: 1 }, { duration: 1 })).toThrow(/finite number/);
    expect(() => new Tween(sprite(), { x: 1 }, { duration: 1, from: { y: 0 } })).toThrow(/does not animate/);
    expect(() => new Tween(sprite(), { x: 1 }, { duration: -1 })).toThrow(RangeError);
  });
});
