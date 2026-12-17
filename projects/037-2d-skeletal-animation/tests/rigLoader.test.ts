import { describe, expect, it } from "vitest";
import { Channel, getClip, getMask, loadRig, RigError, sampleClip } from "../src/core";
import snapvine from "../src/rigs/snapvine.json";
import { oneBoneRig } from "./helpers";

const clipWith = (bones: unknown, extra: object = {}) => ({ ...oneBoneRig(), clips: { c: { duration: 1, loop: true, bones, ...extra } } });

describe("rig loader", () => {
  it("loads a JSON rig and converts degrees to radians", () => {
    const rig = loadRig(JSON.parse(JSON.stringify(snapvine)));
    expect(rig.skeleton.bones[rig.skeleton.indexOf("stem1")]!.rotation).toBeCloseTo((100 * Math.PI) / 180);
    expect([...rig.clips.keys()]).toEqual(["sway", "snap"]);
  });

  it("leaves channels without keys at their bind values", () => {
    const rig = loadRig(clipWith({ a: { translate: [[0, 3, 4]] } }));
    const pose = new Float64Array(5);
    sampleClip(getClip(rig, "c"), 0.4, pose);
    expect([...pose]).toEqual([3, 4, 0, 1, 1]);
  });

  it("uses a key's own curve before the clip default", () => {
    const rig = loadRig(clipWith({ a: { translate: [[0, 0, 0], [0.5, 10, 0, "linear"], [1, 20, 0]] } }, { loop: false, curve: "stepped" }));
    const pose = new Float64Array(5);
    const xAt = (t: number) => (sampleClip(getClip(rig, "c"), t, pose), pose[Channel.X]);
    expect(xAt(0.25)).toBe(0);
    expect(xAt(0.75)).toBe(15);
  });

  it("accepts a looping rotation that gains whole turns", () => {
    expect(() => loadRig(clipWith({ a: { rotate: [[0, 0], [1, 720]] } }))).not.toThrow();
  });

  it.each<[string, unknown, string]>([
    ["not an object", 42, "rig"],
    ["an unknown bone", clipWith({ tail: {} }), "clips.c.bones.tail"],
    ["an unknown channel", clipWith({ a: { spin: [] } }), "clips.c.bones.a.spin"],
    ["no keys", clipWith({ a: { rotate: [] } }), "clips.c.bones.a.rotate"],
    ["keys out of order", clipWith({ a: { rotate: [[0, 0], [0.5, 1], [0.5, 2], [1, 0]] } }), "clips.c.bones.a.rotate[2]"],
    ["a key past the end", clipWith({ a: { rotate: [[0, 0], [2, 0]] } }), "clips.c.bones.a.rotate[1]"],
    ["a loop that jumps at its seam", clipWith({ a: { rotate: [[0, 0], [1, 5]] } }), "clips.c.bones.a.rotate"],
    ["a loop that stops short", clipWith({ a: { rotate: [[0, 0], [0.9, 0]] } }), "clips.c.bones.a.rotate"],
    ["NaN", clipWith({ a: { rotate: [[0, NaN]] } }), "clips.c.bones.a.rotate[0][1]"],
    ["an unknown curve", clipWith({ a: { rotate: [[0, 0, "bouncy"]] } }), "clips.c.bones.a.rotate[0].curve"],
    ["a bezier that runs back in time", clipWith({ a: { rotate: [[0, 0, [1.5, 0, 0, 1]]] } }), "clips.c.bones.a.rotate[0].curve"],
    ["zero duration", clipWith({}, { duration: 0 }), "clips.c.duration"],
    ["an event past the end", clipWith({}, { events: [{ time: 3, name: "x" }] }), "clips.c.events[0].time"],
    ["a mask weight above one", { ...oneBoneRig(), masks: { m: { a: 2 } } }, "masks.m.a"],
    ["a slot with no art", { ...oneBoneRig(), slots: [{ name: "s", color: "c", bone: "a" }] }, "slots[0]"],
    ["a skin missing a color", { ...oneBoneRig(), slots: [{ name: "s", color: "c", bone: "a", ellipse: [0, 0, 1, 1] }], skins: { red: {} } }, "skins.red"],
  ])("rejects %s and names the path", (_, source, path) => {
    try {
      loadRig(source);
    } catch (error) {
      expect(error).toBeInstanceOf(RigError);
      expect((error as RigError).path).toBe(path);
      return;
    }
    expect.unreachable("loadRig should have thrown");
  });

  it("explains a missing clip or mask by name", () => {
    const rig = loadRig(oneBoneRig());
    expect(() => getClip(rig, "dance")).toThrow(/no clip "dance"/);
    expect(() => getMask(rig, "legs")).toThrow(/no mask "legs"/);
  });
});
