import { describe, expect, it, vi } from "vitest";
import { TweenEngine } from "../src/core/engine";
import { easings } from "../src/core/easing";
import { Tween } from "../src/core/tween";
import { stagger } from "../src/core/stagger";

const ball = () => ({ x: 0, y: 0 });
const DT = 1 / 60;

function run(engine: TweenEngine, seconds: number, dt = DT): void {
  for (let t = 0; t < seconds - 1e-9; t += dt) engine.update(dt);
}

describe("TweenEngine", () => {
  it("advances tweens with dt and removes them when finished", () => {
    const engine = new TweenEngine();
    const b = ball();
    const onComplete = vi.fn();
    engine.to(b, { x: 100 }, { duration: 0.5, onComplete });
    run(engine, 0.25);
    expect(b.x).toBeCloseTo(50, 6);
    run(engine, 0.5);
    expect(b.x).toBe(100);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(engine.activeCount).toBe(0);
  });

  it("is frame-rate independent: 30, 60, and 144 Hz agree at the same time", () => {
    const sample = (hz: number) => {
      const engine = new TweenEngine();
      const b = ball();
      engine.to(b, { x: 100 }, { duration: 2, ease: easings.cubicInOut });
      engine.update(0.5); // a hitch
      run(engine, 0.5, 1 / hz);
      return b.x;
    };
    const reference = 100 * easings.cubicInOut(0.5);
    for (const hz of [30, 60, 144]) expect(sample(hz)).toBeCloseTo(reference, 6);
  });

  it("scales time globally and per animation; 0 freezes for hit-stop", () => {
    const engine = new TweenEngine();
    const a = ball();
    const b = ball();
    engine.to(a, { x: 10 }, { duration: 1 });
    engine.to(b, { x: 10 }, { duration: 1, timeScale: 2 });
    engine.timeScale = 0.5;
    engine.update(0.5);
    expect(a.x).toBeCloseTo(2.5, 10);
    expect(b.x).toBeCloseTo(5, 10);
    engine.timeScale = 0;
    engine.update(1);
    expect(a.x).toBeCloseTo(2.5, 10);
    expect(() => (engine.timeScale = -1)).toThrow(RangeError);
  });

  it("auto-overwrite hands contested properties to the newest tween", () => {
    const engine = new TweenEngine();
    const b = ball();
    const first = engine.to(b, { x: 100, y: 100 }, { duration: 1 });
    engine.update(0.5);
    const second = engine.to(b, { x: -50 }, { duration: 1, overwrite: true });
    run(engine, 1);
    expect(b).toEqual({ x: -50, y: 100 }); // y finished by the first tween, x by the second
    expect(first.properties).toEqual(["y"]);
    expect(engine.isPlaying(second)).toBe(false);
  });

  it("overwrite kills a tween that loses every property", () => {
    const engine = new TweenEngine();
    const b = ball();
    const first = engine.to(b, { x: 100 }, { duration: 1 });
    engine.to(b, { x: 0 }, { duration: 1, overwrite: true });
    expect(engine.isPlaying(first)).toBe(false);
  });

  it("pauses, resumes, seeks, completes, and kills", () => {
    const engine = new TweenEngine();
    const b = ball();
    const tween = engine.to(b, { x: 10 }, { duration: 1 });
    engine.update(0.2);
    engine.pause(tween);
    engine.update(0.5);
    expect(b.x).toBeCloseTo(2, 10);
    engine.resume(tween);
    expect(engine.timeOf(tween)).toBeCloseTo(0.2, 10);
    engine.seek(tween, 0.8);
    expect(b.x).toBeCloseTo(8, 10);
    expect(engine.timeOf(tween)).toBe(0.8);
    engine.complete(tween);
    expect(b.x).toBe(10);
    expect(engine.isPlaying(tween)).toBe(false);
    expect(() => engine.pause(tween)).toThrow(/not playing/);

    const other = engine.to(b, { y: 10 }, { duration: 1 });
    engine.kill(other);
    engine.update(1);
    expect(b.y).toBe(0);
  });

  it("killTweensOf can target a subset of properties", () => {
    const engine = new TweenEngine();
    const b = ball();
    const tween = engine.to(b, { x: 10, y: 10 }, { duration: 1 });
    engine.killTweensOf(b, ["x"]);
    expect(engine.isPlaying(tween)).toBe(true);
    engine.killTweensOf(b);
    expect(engine.activeCount).toBe(0);
  });

  it("chains: a tween started from onComplete runs next frame", () => {
    const engine = new TweenEngine();
    const b = ball();
    engine.to(b, { x: 10 }, { duration: 0.5, onComplete: () => engine.to(b, { y: 10 }, { duration: 0.5 }) });
    engine.update(0.5);
    expect(b).toEqual({ x: 10, y: 0 });
    engine.update(0.5);
    expect(b.y).toBe(10);
  });

  it("a callback can safely kill another animation mid-update", () => {
    const engine = new TweenEngine();
    const a = ball();
    const b = ball();
    const victim = new Tween(b, { x: 10 }, { duration: 1 });
    engine.to(a, { x: 1 }, { duration: 0.1, onComplete: () => engine.kill(victim) });
    engine.play(victim);
    engine.update(0.2);
    expect(b.x).toBe(0);
    expect(engine.activeCount).toBe(0);
  });

  it("plays timelines and keeps infinite loops alive", () => {
    const engine = new TweenEngine();
    const b = ball();
    const tl = engine.timeline({ repeat: Infinity, yoyo: true });
    tl.to(b, { x: 10 }, { duration: 1 });
    run(engine, 100.5);
    expect(engine.isPlaying(tl)).toBe(true);
    expect(b.x).toBeCloseTo(5, 4);
    expect(() => engine.complete(tl)).toThrow(/infinitely/);
  });

  it("refuses double play and bad dt", () => {
    const engine = new TweenEngine();
    const tween = engine.to(ball(), { x: 1 }, { duration: 1 });
    expect(() => engine.play(tween)).toThrow(/already/);
    expect(() => engine.update(-1)).toThrow(RangeError);
    expect(() => engine.update(Number.NaN)).toThrow(RangeError);
  });
});

describe("stress", () => {
  it("drives 5,000 staggered yoyo tweens to their exact end values", () => {
    const engine = new TweenEngine();
    const count = 5000;
    const dots = Array.from({ length: count }, () => ({ y: 0 }));
    const delays = stagger(count, 0.0002, { from: "center" });
    dots.forEach((d, i) => engine.to(d, { y: 1 }, { duration: 0.3, delay: delays[i], repeat: 2, yoyo: true }));
    const started = performance.now();
    let frames = 0;
    while (engine.activeCount > 0) {
      engine.update(DT);
      frames++;
    }
    const msPerFrame = (performance.now() - started) / frames;
    // repeat 2 with yoyo: forward, back, forward → ends at the target.
    expect(dots.every((d) => d.y === 1)).toBe(true);
    expect(frames).toBeLessThan(120);
    expect(msPerFrame).toBeLessThan(16); // generous: well within a frame budget
  });
});
