/** Throughput of the hot queries a game runs every frame or every turn. Run with `npm run bench`. */
import { bench, describe } from "vitest";
import { createLayout, fieldOfView, findPath, hex, hexagonShape, hexKey, pixelToHex, reachable, type Hex } from "../src/core";

const RADIUS = 30;
const board = new Set(hexagonShape(RADIUS).map(hexKey));
// A wall across the middle with a gap at one end, so A* has to work for its path.
const wall = new Set(Array.from({ length: 2 * RADIUS - 4 }, (_, i) => hexKey(hex(0, -RADIUS + 4 + i))));
const cost = (_from: Hex, to: Hex) => (board.has(hexKey(to)) && !wall.has(hexKey(to)) ? 1 : Infinity);
const opaque = (h: Hex) => wall.has(hexKey(h));
const layout = createLayout("pointy", 16, { x: 480, y: 360 });

describe("search", () => {
  bench("findPath across a radius-30 board around a wall", () => {
    findPath(hex(-20, 10), hex(20, -10), cost);
  });
  bench("reachable with 8 movement points", () => {
    reachable(hex(-5, 0), 8, cost);
  });
});

describe("queries", () => {
  bench("fieldOfView radius 10 next to a wall", () => {
    fieldOfView(hex(-2, 0), 10, opaque);
  });
  bench("pixelToHex × 1000", () => {
    for (let i = 0; i < 1000; i++) pixelToHex(layout, { x: (i * 7.3) % 960, y: (i * 3.1) % 720 });
  });
});
