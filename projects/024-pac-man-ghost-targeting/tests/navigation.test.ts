import { describe, expect, it } from "vitest";
import { opposite, type Dir } from "../src/core/direction";
import { DEFAULT_LAYOUT } from "../src/core/layout";
import { parseMaze } from "../src/core/maze";
import { legalExits, steerToward, wander } from "../src/core/navigation";
import { mulberry32 } from "../src/core/rng";

const maze = parseMaze(DEFAULT_LAYOUT);
const roam = { respectNoUp: true };

describe("steerToward", () => {
  it("never reverses, even when the target is directly behind", () => {
    // (3,1) is a horizontal corridor: the only non-reverse exit is onward.
    expect(steerToward(maze, { x: 3, y: 1 }, "right", { x: 0, y: 1 }, roam)).toBe("right");
  });

  it("takes the exit whose next tile is closest to the target", () => {
    // (6,4) is a four-way junction.
    expect(steerToward(maze, { x: 6, y: 4 }, "right", { x: 6, y: 28 }, roam)).toBe("down");
    expect(steerToward(maze, { x: 6, y: 4 }, "right", { x: 6, y: -5 }, roam)).toBe("up");
    expect(steerToward(maze, { x: 6, y: 4 }, "right", { x: 26, y: 4 }, roam)).toBe("right");
  });

  it("breaks ties in the order up, left, down, right", () => {
    // up → (6,3) and right → (7,4) are both 1 away from (7,3).
    expect(steerToward(maze, { x: 6, y: 4 }, "right", { x: 7, y: 3 }, roam)).toBe("up");
    // left → (5,4) and down → (6,5) are both 1 away from (5,5).
    expect(steerToward(maze, { x: 6, y: 4 }, "left", { x: 5, y: 5 }, roam)).toBe("left");
  });

  it("forbids turning up on no-up tiles, unless the ghost is just eyes", () => {
    const tile = { x: 12, y: 10 };
    const above = { x: 12, y: -10 };
    expect(steerToward(maze, tile, "left", above, roam)).toBe("left");
    expect(steerToward(maze, tile, "left", above, { respectNoUp: false })).toBe("up");
  });

  it("turns around only in a dead end", () => {
    // A corridor that stops at (5,1): the only way on is back.
    const corridor = parseMaze(["#######", "#P.G..#", "###-###", "#HHHHH#", "#HHHHH#", "#HHHHH#", "#######"]);
    expect(steerToward(corridor, { x: 5, y: 1 }, "right", { x: 9, y: 1 }, roam)).toBe("left");
  });
});

describe("legalExits", () => {
  it("excludes walls and the reverse direction", () => {
    expect(legalExits(maze, { x: 6, y: 4 }, "right", true)).toEqual(["up", "down", "right"]);
    expect(legalExits(maze, { x: 3, y: 1 }, "left", true)).toEqual(["left"]);
  });
});

describe("wander (frightened)", () => {
  it("is reproducible for a given seed", () => {
    const run = (seed: number): Dir[] => {
      const rng = mulberry32(seed);
      return Array.from({ length: 20 }, () => wander(maze, { x: 6, y: 4 }, "right", rng));
    };
    expect(run(7)).toEqual(run(7));
  });

  it("never reverses and eventually uses every legal exit", () => {
    const rng = mulberry32(42);
    const seen = new Set<Dir>();
    for (let i = 0; i < 200; i++) {
      const d = wander(maze, { x: 6, y: 4 }, "right", rng);
      expect(d).not.toBe(opposite("right"));
      seen.add(d);
    }
    expect([...seen].sort()).toEqual(["down", "right", "up"]);
  });

  it("falls through to the next direction in priority order when the roll is blocked", () => {
    // Roll 0.3 → "left", which is the reverse here; next in order is "down".
    expect(wander(maze, { x: 6, y: 4 }, "right", () => 0.3)).toBe("down");
    // Roll 0.0 → "up", but (3,1) has no up exit; left is reverse; down is wall; → right.
    expect(wander(maze, { x: 3, y: 1 }, "right", () => 0)).toBe("right");
  });

  it("ignores no-up tiles, like the arcade's frightened ghosts", () => {
    expect(wander(maze, { x: 12, y: 10 }, "left", () => 0)).toBe("up");
  });
});
