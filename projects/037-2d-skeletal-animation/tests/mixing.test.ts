import { describe, expect, it } from "vitest";
import { Animator, BlendSpace1D, Channel, ClipMotion, degToRad, getClip, loadRig, mulberry32, radToDeg, wrapAngle, type ClipSource, type Motion } from "../src/core";
import { eventsBetween } from "../src/core/clip";
import { oneBoneRig } from "./helpers";

const hold = (degrees: number, extra: Partial<ClipSource> = {}): ClipSource => ({
  duration: 1,
  loop: true,
  bones: { a: { rotate: [[0, degrees]] } },
  ...extra,
});

function setup(clips: Record<string, ClipSource>) {
  const rig = loadRig(oneBoneRig(clips));
  const animator = new Animator(rig.skeleton);
  const motion = (name: string): Motion => new ClipMotion(getClip(rig, name));
  const degrees = () => {
    animator.evaluate();
    return radToDeg(animator.local[Channel.Rotation]!);
  };
  return { rig, animator, motion, degrees };
}

describe("cross-fading", () => {
  it("moves from one clip to the next over the fade", () => {
    const { animator, motion, degrees } = setup({ low: hold(0), high: hold(80) });
    const layer = animator.addLayer();
    layer.play(motion("low"), { fade: 0 });
    layer.play(motion("high"), { fade: 0.4 });
    expect(degrees()).toBeCloseTo(0);
    animator.update(0.2);
    expect(degrees()).toBeCloseTo(40);
    animator.update(0.2);
    expect(degrees()).toBeCloseTo(80);
  });

  it("never pops when fades interrupt fades, however fast", () => {
    const { animator, motion, degrees } = setup({ a: hold(0), b: hold(90), c: hold(-60), d: hold(30) });
    const layer = animator.addLayer();
    const rng = mulberry32(11);
    layer.play(motion("a"), { fade: 0 });
    let previous = degrees();
    for (let i = 0; i < 2000; i++) {
      if (rng() < 0.15) layer.play(motion("abcd"[Math.floor(rng() * 4)]!), { fade: 0.3 });
      expect(degrees()).toBeCloseTo(previous, 9); // starting a fade changes nothing on screen
      animator.update(1 / 120);
      const now = degrees();
      expect(Math.abs(now - previous)).toBeLessThan(12);
      previous = now;
    }
  });

  it("does not unwind a finished somersault", () => {
    const { animator, motion, degrees } = setup({
      flip: { duration: 0.5, loop: false, bones: { a: { rotate: [[0, 0, "linear"], [0.5, -360]] } } },
      stand: hold(0),
    });
    const layer = animator.addLayer();
    layer.play(motion("flip"), { fade: 0 });
    animator.update(0.25);
    expect(degrees()).toBeCloseTo(-180); // the clip itself does go the long way round
    animator.update(0.25);
    layer.play(motion("stand"), { fade: 0.2 });
    for (let i = 0; i < 10; i++) {
      animator.update(0.02);
      expect(Math.abs(wrapAngle(degToRad(degrees())))).toBeLessThan(1e-9);
    }
  });

  it("keeps turning the same way when the two clips pass through opposite directions mid-fade", () => {
    // The gap between the clips starts at 150 degrees and grows past 180 during the fade.
    const { animator, motion, degrees } = setup({
      spin: { duration: 1, loop: true, curve: "linear", bones: { a: { rotate: [[0, 0], [1, -360]] } } },
      still: hold(150),
    });
    const layer = animator.addLayer();
    layer.play(motion("spin"), { fade: 0 });
    layer.play(motion("still"), { fade: 0.4 });
    let previous = degrees();
    for (let i = 0; i < 80; i++) {
      animator.update(0.005);
      const now = degrees();
      expect(Math.abs(radToDeg(wrapAngle(degToRad(now - previous))))).toBeLessThan(6);
      previous = now;
    }
    expect(wrapAngle(degToRad(previous - 150))).toBeCloseTo(0, 6);
  });

  it("refuses to play one motion instance twice, which would double its speed", () => {
    const { animator, motion } = setup({ a: hold(0) });
    const layer = animator.addLayer();
    const shared = motion("a");
    layer.play(shared);
    expect(() => layer.play(shared)).toThrow(/already playing/);
  });

  it("rejects time that runs backward or is not a number", () => {
    const { animator } = setup({});
    expect(() => animator.update(-0.1)).toThrow(RangeError);
    expect(() => animator.update(NaN)).toThrow(RangeError);
  });
});

describe("layers", () => {
  const arm = () =>
    loadRig({
      name: "arm",
      bones: [{ name: "upper", length: 10 }, { name: "fore", parent: "upper", x: 10, length: 10 }],
      masks: { fore: { fore: 1 } },
      clips: {
        base: { duration: 1, loop: true, bones: { upper: { rotate: [[0, 10]] }, fore: { rotate: [[0, 20]] } } },
        top: { duration: 1, loop: true, bones: { upper: { rotate: [[0, 50]], scale: [[0, 2, 2]] }, fore: { rotate: [[0, 60]], scale: [[0, 2, 2]] } } },
        hit: { duration: 0.2, loop: false, bones: { fore: { rotate: [[0, 60]] } } },
      },
    });
  const angles = (animator: Animator) => {
    animator.evaluate();
    return [animator.local[Channel.Rotation]!, animator.local[5 + Channel.Rotation]!].map((r) => Math.round(radToDeg(r)));
  };

  it("overrides only masked bones, then reveals the base when released", () => {
    const rig = arm();
    const animator = new Animator(rig.skeleton);
    animator.addLayer().play(new ClipMotion(getClip(rig, "base")), { fade: 0 });
    const top = animator.addLayer({ mask: rig.masks.get("fore") });
    top.play(new ClipMotion(getClip(rig, "top")), { fade: 0.2 });
    animator.update(0.1);
    expect(angles(animator)).toEqual([10, 40]);
    animator.update(0.1);
    expect(angles(animator)).toEqual([10, 60]);
    top.release(0.2);
    expect(top.current).toBeNull();
    animator.update(0.1);
    expect(angles(animator)).toEqual([10, 40]);
    animator.update(0.1);
    expect(angles(animator)).toEqual([10, 20]);
  });

  it("stacks additive rotations and multiplies additive scales", () => {
    const rig = arm();
    const animator = new Animator(rig.skeleton);
    animator.addLayer().play(new ClipMotion(getClip(rig, "top")), { fade: 0 });
    animator.addLayer({ mode: "additive" }).play(new ClipMotion(getClip(rig, "top")), { fade: 0 });
    expect(angles(animator)).toEqual([100, 120]);
    expect(animator.local[Channel.ScaleX]).toBeCloseTo(4);
  });

  it("releases a one-shot by itself once it ends", () => {
    const rig = arm();
    const animator = new Animator(rig.skeleton);
    const layer = animator.addLayer();
    layer.play(new ClipMotion(getClip(rig, "hit")), { fade: 0.1, onEnd: "release" });
    animator.update(0.15);
    expect(angles(animator)).toEqual([0, 60]);
    for (let i = 0; i < 10; i++) animator.update(0.05);
    expect(layer.current).toBeNull();
    expect(angles(animator)).toEqual([0, 0]);
  });

  it("can restart a layer while it is fading out without popping", () => {
    const rig = arm();
    const animator = new Animator(rig.skeleton);
    const layer = animator.addLayer();
    layer.play(new ClipMotion(getClip(rig, "top")), { fade: 0 });
    layer.release(0.2);
    animator.update(0.1);
    const before = angles(animator);
    layer.play(new ClipMotion(getClip(rig, "base")), { fade: 0.2 });
    expect(angles(animator)).toEqual(before);
    animator.update(0.2);
    expect(angles(animator)).toEqual([10, 20]);
  });
});

describe("events", () => {
  const { rig } = setup({
    loop: hold(0, { duration: 0.7, events: [{ time: 0, name: "start" }, { time: 0.3, name: "mid" }, { time: 0.7, name: "seam" }] }),
    once: hold(0, { duration: 0.7, loop: false, events: [{ time: 0, name: "start" }, { time: 0.7, name: "end" }] }),
  });
  const collect = (name: string, steps: number[]) => {
    const seen: string[] = [];
    let t = 0;
    for (const dt of steps) {
      eventsBetween(getClip(rig, name), t, t + dt, (e) => seen.push(e.name));
      t += dt;
    }
    return seen;
  };

  it("fires each event exactly once however time is sliced", () => {
    const rng = mulberry32(5);
    const steps: number[] = [];
    let total = 0;
    while (total < 50) {
      const dt = rng() < 0.1 ? rng() * 3 : rng() * 0.03; // mostly frames, some long hitches
      steps.push(dt);
      total += dt;
    }
    const oneBigStep = collect("loop", [steps.reduce((a, b) => a + b, 0)]);
    expect(collect("loop", steps)).toEqual(oneBigStep);
    expect(oneBigStep.filter((name) => name === "mid")).toHaveLength(Math.ceil((total - 0.3) / 0.7));
  });

  it("fires a one-shot's final event once, and nothing after", () => {
    const { animator, motion } = setup({ once: hold(0, { loop: false, events: [{ time: 1, name: "end" }] }) });
    animator.addLayer().play(motion("once"), { fade: 0 });
    const fired = Array.from({ length: 30 }, () => animator.update(0.1)).flat();
    expect(fired.map((e) => [e.name, e.clip])).toEqual([["end", "once"]]);
    expect(collect("once", [0.7])).toEqual(["start", "end"]);
  });

  it("silences a clip as soon as it starts fading out", () => {
    const { animator, motion } = setup({ walk: hold(0, { events: [{ time: 0.5, name: "step" }] }), idle: hold(0) });
    const layer = animator.addLayer();
    layer.play(motion("walk"), { fade: 0 });
    animator.update(0.4);
    layer.play(motion("idle"), { fade: 0.5 });
    expect(animator.update(0.3)).toEqual([]);
  });
});

describe("blend space", () => {
  const { rig } = setup({
    slow: hold(0, { duration: 1, events: [{ time: 0.5, name: "step" }] }),
    fast: hold(40, { duration: 0.5, events: [{ time: 0.25, name: "step" }] }),
    once: hold(0, { loop: false }),
  });
  const points = [{ at: 0, clip: getClip(rig, "slow") }, { at: 100, clip: getClip(rig, "fast") }];
  const rotation = (motion: Motion) => {
    const pose = new Float64Array(5);
    motion.sample(pose);
    return radToDeg(pose[Channel.Rotation]!);
  };

  it("interpolates between neighbours and clamps outside the range", () => {
    const space = new BlendSpace1D("move", 1, points);
    space.setParameter(25);
    expect(rotation(space)).toBeCloseTo(10);
    space.setParameter(999);
    expect(rotation(space)).toBeCloseTo(40);
    space.setParameter(-5);
    expect(rotation(space)).toBeCloseTo(0);
  });

  it("blends cycle length and fires each footfall once per cycle", () => {
    const space = new BlendSpace1D("move", 1, points);
    space.setParameter(50); // cycle is 0.75 s
    const clips: string[] = [];
    for (let i = 0; i < 750; i++) space.advance(0.01, (_, clip) => clips.push(clip.name));
    expect(clips).toHaveLength(10);
  });

  it("neither repeats nor drops a footfall when the dominant clip changes mid-cycle", () => {
    const space = new BlendSpace1D("move", 1, points);
    let steps = 0;
    const phaseDt = (speed: number) => 0.01 * (1 - speed / 200); // advances phase by exactly 0.01
    for (let i = 0; i < 2000; i++) {
      const speed = i % 2 === 0 ? 30 : 70;
      space.setParameter(speed);
      space.advance(phaseDt(speed), () => steps++);
    }
    expect(steps).toBe(20);
  });

  it("rejects clips that cannot be blended", () => {
    expect(() => new BlendSpace1D("x", 1, points.slice(0, 1))).toThrow(/at least two/);
    expect(() => new BlendSpace1D("x", 1, [...points].reverse())).toThrow(/increasing/);
    expect(() => new BlendSpace1D("x", 1, [points[0]!, { at: 5, clip: getClip(rig, "once") }])).toThrow(/must loop/);
  });
});
