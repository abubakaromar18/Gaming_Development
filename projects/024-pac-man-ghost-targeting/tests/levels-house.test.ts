import { describe, expect, it } from "vitest";
import { createHouse, nextRelease, recordDot, tickIdle, useGlobalCounter, type HouseGhost } from "../src/core/house";
import { levelSpec } from "../src/core/levels";

describe("levelSpec", () => {
  it("uses the arcade's level 1 values", () => {
    const l1 = levelSpec(1);
    expect(l1.pacSpeed).toBe(0.8);
    expect(l1.ghostSpeed).toBe(0.75);
    expect(l1.ghostTunnelSpeed).toBe(0.4);
    expect(l1.frightSeconds).toBe(6);
    expect(l1.elroy1Dots).toBe(20);
    expect(l1.elroy2Dots).toBe(10);
    expect(l1.dotLimits).toEqual({ pinky: 0, inky: 30, clyde: 60 });
  });

  it("gets harder: faster ghosts, shorter fright, earlier Elroy", () => {
    expect(levelSpec(5).ghostSpeed).toBeGreaterThan(levelSpec(1).ghostSpeed);
    expect(levelSpec(5).frightSeconds).toBeLessThan(levelSpec(1).frightSeconds);
    expect(levelSpec(9).elroy1Dots).toBeGreaterThan(levelSpec(1).elroy1Dots);
    expect(levelSpec(2).dotLimits).toEqual({ pinky: 0, inky: 0, clyde: 50 });
  });

  it("ends fright entirely on late levels and slows Pac-Man from level 21", () => {
    expect(levelSpec(17).frightSeconds).toBe(0);
    expect(levelSpec(40).frightSeconds).toBe(0);
    expect(levelSpec(21).pacSpeed).toBe(0.9);
  });

  it.each([0, -1, 1.5, Number.NaN])("rejects level %s", (level) => {
    expect(() => levelSpec(level)).toThrow(RangeError);
  });
});

describe("ghost house", () => {
  const limits = levelSpec(1).dotLimits;
  const allWaiting: HouseGhost[] = ["pinky", "inky", "clyde"];

  it("releases Pinky immediately on level 1", () => {
    expect(nextRelease(createHouse(), allWaiting, limits, 4)).toBe("pinky");
  });

  it("only the first ghost still waiting counts dots", () => {
    const house = createHouse();
    for (let i = 0; i < 29; i++) recordDot(house, ["inky", "clyde"]);
    expect(house.personal).toEqual({ pinky: 0, inky: 29, clyde: 0 });
    expect(nextRelease(house, ["inky", "clyde"], limits, 4)).toBeNull();
    recordDot(house, ["inky", "clyde"]);
    expect(nextRelease(house, ["inky", "clyde"], limits, 4)).toBe("inky");
  });

  it("makes Clyde wait for 60 dots of his own", () => {
    const house = createHouse();
    for (let i = 0; i < 59; i++) recordDot(house, ["clyde"]);
    expect(nextRelease(house, ["clyde"], limits, 4)).toBeNull();
    recordDot(house, ["clyde"]);
    expect(nextRelease(house, ["clyde"], limits, 4)).toBe("clyde");
  });

  it("pushes a ghost out when Pac-Man stops eating, then restarts the idle timer", () => {
    const house = createHouse();
    tickIdle(house, 3.9);
    expect(nextRelease(house, ["inky", "clyde"], limits, 4)).toBeNull();
    tickIdle(house, 0.2);
    expect(nextRelease(house, ["inky", "clyde"], limits, 4)).toBe("inky");
    expect(house.idle).toBe(0);
  });

  it("eating a dot resets the idle timer", () => {
    const house = createHouse();
    tickIdle(house, 3.5);
    recordDot(house, ["inky"]);
    expect(house.idle).toBe(0);
  });

  it("after a death, uses a shared counter: 7, 17, 32, then personal counters again", () => {
    const house = createHouse();
    useGlobalCounter(house);
    const waiting: HouseGhost[] = ["pinky", "inky", "clyde"];
    const releasedAt: Record<string, number> = {};
    for (let dots = 1; dots <= 40 && waiting.length > 0; dots++) {
      recordDot(house, waiting);
      const g = nextRelease(house, waiting, limits, 4);
      if (g) {
        releasedAt[g] = dots;
        waiting.shift();
      }
    }
    expect(releasedAt).toEqual({ pinky: 7, inky: 17, clyde: 32 });
    expect(house.global).toBeNull();
    expect(house.personal).toEqual({ pinky: 0, inky: 0, clyde: 0 });
  });
});
