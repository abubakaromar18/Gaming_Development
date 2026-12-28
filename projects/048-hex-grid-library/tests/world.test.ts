import { describe, expect, it } from "vitest";
import { DEFAULT_WORLD, hex, hexKey, HexMap, mulberry32, rangeCount, World, type Terrain } from "../src/core";

const snapshot = (w: World) => [...w.tiles.entries()].map(([h, t]) => `${hexKey(h)}=${t}`).sort();

describe("World.generate", () => {
  it("is deterministic for a seed and differs across seeds", () => {
    expect(snapshot(World.generate(mulberry32(7)))).toEqual(snapshot(World.generate(mulberry32(7))));
    expect(snapshot(World.generate(mulberry32(7)))).not.toEqual(snapshot(World.generate(mulberry32(8))));
  });

  it("fills a hexagon of the configured radius with a mix of terrain", () => {
    const world = World.generate(mulberry32(48));
    expect(world.tiles.size).toBe(rangeCount(DEFAULT_WORLD.radius));
    const kinds = new Set([...world.tiles.entries()].map(([, t]) => t));
    expect(kinds.size).toBeGreaterThanOrEqual(4);
    expect(kinds.has("water")).toBe(true);
  });

  it("validates its config", () => {
    expect(() => World.generate(mulberry32(1), { ...DEFAULT_WORLD, radius: -1 })).toThrow(RangeError);
    expect(() => World.generate(mulberry32(1), { ...DEFAULT_WORLD, bands: [["water", 0.5], ["sand", 0.4]] })).toThrow(RangeError);
  });
});

describe("World rules", () => {
  const tiles = new HexMap<Terrain>().set(hex(0, 0), "grass").set(hex(1, 0), "forest").set(hex(2, 0), "mountain");
  const world = new World(tiles);

  it("derives step cost and opacity from terrain, treating off-map as blocked", () => {
    expect(world.stepCost(hex(0, 0), hex(1, 0))).toBe(2);
    expect(world.stepCost(hex(1, 0), hex(2, 0))).toBe(Infinity);
    expect(world.stepCost(hex(0, 0), hex(-1, 0))).toBe(Infinity);
    expect(world.isOpaque(hex(1, 0))).toBe(true);
    expect(world.isOpaque(hex(0, 0))).toBe(false);
    expect(world.isOpaque(hex(9, 9))).toBe(true);
  });

  it("starts the unit on the passable tile nearest the centre", () => {
    expect(world.startHex()).toEqual(hex(0, 0));
    expect(() => new World(new HexMap<Terrain>().set(hex(0, 0), "water")).startHex()).toThrow(RangeError);
    expect(() => new World(new HexMap<Terrain>())).toThrow(RangeError);
  });
});
