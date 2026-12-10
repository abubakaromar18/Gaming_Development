import { describe, expect, it } from "vitest";
import { AssetManager, defineAsset, MissingAssetError, type LoadProgress } from "../../src/engine";

const NUMBERS = defineAsset<number[]>("numbers", "data.numbers", { count: 3 });
const GREETING = defineAsset<string>("text", "text.greeting", "hello");
const BROKEN = defineAsset<string>("text", "text.broken", null);

function manager() {
  const assets = new AssetManager();
  let calls = 0;
  assets.register("numbers", async (h) => {
    calls++;
    const { count } = h.params as { count: number };
    return Array.from({ length: count }, (_, i) => i);
  });
  assets.register("text", async (h) => {
    if (typeof h.params !== "string") throw new Error("no text");
    return h.params.toUpperCase();
  });
  return { assets, calls: () => calls };
}

describe("AssetManager", () => {
  it("loads through the registered loader and returns typed values", async () => {
    const { assets } = manager();
    await assets.load(NUMBERS);
    const nums: number[] = assets.get(NUMBERS);
    expect(nums).toEqual([0, 1, 2]);
    expect(assets.has(NUMBERS)).toBe(true);
  });

  it("shares in-flight and cached loads for the same key", async () => {
    const { assets, calls } = manager();
    const [a, b] = await Promise.all([assets.load(NUMBERS), assets.load(NUMBERS)]);
    await assets.load(NUMBERS);
    expect(a).toBe(b);
    expect(calls()).toBe(1);
  });

  it("reports progress and collects failures without rejecting the batch", async () => {
    const { assets } = manager();
    const progress: LoadProgress[] = [];
    const report = await assets.loadAll([NUMBERS, GREETING, BROKEN, GREETING], (p) => progress.push(p));
    expect([...report.loaded].sort()).toEqual(["data.numbers", "text.greeting"]);
    expect(report.failed.map((f) => f.key)).toEqual(["text.broken"]);
    expect(report.failed[0]!.error.message).toBe("no text");
    expect(progress).toHaveLength(3);
    expect(progress.at(-1)).toEqual({ done: 2, failed: 1, total: 3 });
    expect(assets.get(GREETING)).toBe("HELLO");
  });

  it("fails clearly for unknown kinds, missing assets, and kind mismatches", async () => {
    const { assets } = manager();
    await expect(assets.load(defineAsset("audio", "sfx.boom"))).rejects.toThrow(/no loader registered for kind "audio"/);
    expect(() => assets.get(GREETING)).toThrow(MissingAssetError);
    await assets.load(GREETING);
    expect(() => assets.get(defineAsset<number[]>("numbers", "text.greeting"))).toThrow(/loaded as "text"/);
    expect(() => assets.register("text", async () => "")).toThrow(/already registered/);
  });

  it("unloads assets so they can be reloaded", async () => {
    const { assets, calls } = manager();
    await assets.load(NUMBERS);
    expect(assets.unload(NUMBERS)).toBe(true);
    expect(assets.size).toBe(0);
    await assets.load(NUMBERS);
    expect(calls()).toBe(2);
  });
});
