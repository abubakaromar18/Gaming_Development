import type { IndexedSurface } from "../core";
import { C, COLOR_COUNT } from "./themes";

/**
 * A calibration screen: the worst cases for scaling and CRT filters.
 *
 * One-pixel checkerboards and line grids show uneven pixels at fractional
 * scales immediately (some cells come out fatter); horizontal one-pixel lines
 * beat against scanlines into a moiré; the border shows how much curvature
 * crops; the strip shows every palette slot.
 */
export function renderTestPattern(target: IndexedSurface): void {
  const on = C.TOWER_WHITE;
  const off = C.VOID;
  target.clear(off);

  const tile = (x0: number, pick: (x: number, y: number) => boolean): void => {
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) target.set(x0 + x, 12 + y, pick(x, y) ? on : off);
    }
  };
  tile(12, (x, y) => ((x + y) & 1) === 0); // 1-px checkerboard
  tile(88, (x) => (x & 1) === 0); // 1-px vertical lines
  tile(164, (_x, y) => (y & 1) === 0); // 1-px horizontal lines
  tile(240, (x, y) => (((x >> 1) + (y >> 1)) & 1) === 0); // 2-px checkerboard

  const strip = Math.floor((target.width - 24) / COLOR_COUNT);
  for (let i = 0; i < COLOR_COUNT; i++) target.fillRect(12 + i * strip, 92, strip, 20, i);

  target.fillCircle(160, 146, 24, on);
  target.fillCircle(160, 146, 22, off);
  target.fillRect(136, 146, 49, 1, on);
  target.fillRect(160, 122, 1, 49, on);

  target.fillRect(0, 0, target.width, 1, on);
  target.fillRect(0, target.height - 1, target.width, 1, on);
  target.fillRect(0, 0, 1, target.height, on);
  target.fillRect(target.width - 1, 0, 1, target.height, on);
}
