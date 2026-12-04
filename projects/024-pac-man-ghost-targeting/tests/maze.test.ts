import { describe, expect, it } from "vitest";
import { offset } from "../src/core/direction";
import { DEFAULT_LAYOUT, mirror } from "../src/core/layout";
import { cellAt, countPellets, isNoUp, isOpen, isTunnel, MazeError, parseMaze, wrapTile } from "../src/core/maze";
import { openNeighbours, TINY_LAYOUT } from "./helpers";

const maze = parseMaze(DEFAULT_LAYOUT);

describe("default layout", () => {
  it("parses to a 27×29 maze with four energizers", () => {
    expect(maze.width).toBe(27);
    expect(maze.height).toBe(29);
    expect(maze.pellets.filter((p) => p === "energizer")).toHaveLength(4);
    expect(countPellets(maze.pellets)).toBe(253);
  });

  it("is left/right symmetric", () => {
    for (const row of DEFAULT_LAYOUT) expect([...row].reverse().join("")).toBe(row);
  });

  it("has no dead ends, so a ghost that may not reverse always has a way on", () => {
    maze.cells.forEach((cell, i) => {
      if (cell !== "path") return;
      const tile = { x: i % maze.width, y: Math.floor(i / maze.width) };
      expect(openNeighbours(maze, tile).length, `tile ${tile.x},${tile.y}`).toBeGreaterThanOrEqual(2);
    });
  });

  it("connects every path tile to Pac-Man's spawn", () => {
    const seen = new Set<string>();
    const queue = [maze.pacSpawn];
    while (queue.length > 0) {
      const t = queue.pop()!;
      const key = `${t.x},${t.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const d of openNeighbours(maze, t)) queue.push(wrapTile(maze, offset(t, d)));
    }
    const pathTiles = maze.cells.filter((c) => c === "path").length;
    expect(seen.size).toBe(pathTiles);
  });

  it("places the house exit above the door and three slots inside", () => {
    expect(cellAt(maze, maze.door)).toBe("door");
    expect(maze.door).toEqual({ x: maze.houseExit.x, y: maze.houseExit.y + 1 });
    for (const slot of maze.houseSlots) expect(cellAt(maze, slot)).toBe("house");
  });

  it("wraps columns through the side tunnels and treats rows outside as wall", () => {
    const row = 13;
    expect(isTunnel(maze, { x: 0, y: row })).toBe(true);
    expect(cellAt(maze, { x: -1, y: row })).toBe(cellAt(maze, { x: maze.width - 1, y: row }));
    expect(wrapTile(maze, { x: maze.width, y: row })).toEqual({ x: 0, y: row });
    expect(cellAt(maze, { x: 5, y: -1 })).toBe("wall");
    expect(isOpen(maze, { x: 5, y: maze.height })).toBe(false);
  });

  it("marks the no-up tiles above the house and above Pac-Man's spawn", () => {
    expect(isNoUp(maze, { x: 12, y: 10 })).toBe(true);
    expect(isNoUp(maze, { x: 12, y: 21 })).toBe(true);
    expect(isNoUp(maze, { x: 6, y: 4 })).toBe(false);
  });
});

describe("mirror", () => {
  it("reflects around the last character", () => {
    expect(mirror("#.o")).toBe("#.o.#");
  });
});

describe("parseMaze validation", () => {
  const replaceRow = (rows: readonly string[], y: number, row: string): string[] => rows.map((r, i) => (i === y ? row : r));

  it("accepts the tiny test layout", () => {
    expect(() => parseMaze(TINY_LAYOUT)).not.toThrow();
  });

  it.each([
    ["ragged rows", replaceRow(TINY_LAYOUT, 3, "#.#HHHHH#."), /row 3 has 10 columns, expected 11/],
    ["unknown characters", replaceRow(TINY_LAYOUT, 1, "#o...G..x.#"), /unknown character 'x' at row 1, column 8/],
    ["a missing spawn", replaceRow(TINY_LAYOUT, 7, "#.........#"), /no Pac-Man spawn/],
    ["two spawns", replaceRow(TINY_LAYOUT, 1, "#o..PG...o#"), /second Pac-Man spawn 'P' at row 7, column 5/],
    ["a missing house exit", replaceRow(TINY_LAYOUT, 1, "#o.......o#"), /no ghost-house exit/],
    ["no door under the exit", replaceRow(TINY_LAYOUT, 2, "#.#######.#"), /must be a door/],
    ["a one-sided tunnel", replaceRow(TINY_LAYOUT, 7, ".....P....#"), /row 7 has a tunnel opening on one side only/],
  ])("rejects %s with a precise message", (_name, rows, message) => {
    expect(() => parseMaze(rows)).toThrow(MazeError);
    expect(() => parseMaze(rows)).toThrow(message);
  });

  it("rejects a house too small for three slots", () => {
    const rows = replaceRow(TINY_LAYOUT, 4, "#.##HHH##.#");
    expect(() => parseMaze(rows)).toThrow(/slot at row 4, column 3/);
  });
});
