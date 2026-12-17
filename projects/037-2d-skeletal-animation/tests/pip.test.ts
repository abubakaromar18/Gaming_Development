import { describe, expect, it } from "vitest";
import { Animator, boneOrigin, ClipMotion, getClip, loadRig, transformPoint } from "../src/core";
import { pipSource, RUN_SPEED, WALK_SPEED } from "../src/rigs/pip";

const rig = loadRig(pipSource);

/** Plays a gait while moving forward at `speed`, recording each ankle and sole. */
function stride(clipName: string, speed: number, side: "Near" | "Far") {
  const clip = getClip(rig, clipName);
  const animator = new Animator(rig.skeleton);
  animator.addLayer().play(new ClipMotion(clip), { fade: 0 });
  const foot = rig.skeleton.indexOf(`foot${side}`);
  const samples = 96;
  return Array.from({ length: samples }, (_, i) => {
    const time = (i / samples) * clip.duration;
    animator.place(speed * time, 0);
    animator.evaluate();
    const sole = Math.min(transformPoint(animator.world, foot, -7, -6).y, transformPoint(animator.world, foot, 16, -6).y);
    const ankle = boneOrigin(animator.world, foot);
    animator.update(clip.duration / samples);
    return { phase: i / samples, x: ankle.x, sole };
  });
}

describe("Pip's gaits", () => {
  it.each([
    ["walk", WALK_SPEED, 0, 0.6],
    ["run", RUN_SPEED, 0, 0.22],
  ])("keeps the %s stance foot planted at its authored speed", (clip, speed, from, to) => {
    const stance = stride(clip, speed, "Near").filter((s) => s.phase >= from && s.phase <= to);
    const xs = stance.map((s) => s.x);
    const slide = Math.max(...xs) - Math.min(...xs);
    const distanceCovered = speed * getClip(rig, clip).duration * (to - from);
    expect(slide / distanceCovered).toBeLessThan(0.08);
  });

  it("would visibly skate at any other speed", () => {
    const xs = stride("walk", WALK_SPEED * 1.5, "Near").filter((s) => s.phase <= 0.6).map((s) => s.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(15);
  });

  it.each(["walk", "run"])("keeps both soles at or above the ground in the %s", (clip) => {
    for (const side of ["Near", "Far"] as const) {
      for (const { sole, phase } of stride(clip, 0, side)) expect(sole, `${side} foot at phase ${phase}`).toBeGreaterThan(-4);
    }
  });

  it("holds the feet still while idling", () => {
    const xs = stride("idle", 0, "Near").map((s) => s.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(1);
  });
});
