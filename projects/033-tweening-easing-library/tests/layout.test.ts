import { describe, expect, it } from "vitest";
import { contains, GALLERY, galleryCell, galleryHit } from "../src/view/layout";

describe("playground layout", () => {
  it("hit-tests the gallery cell under the pointer", () => {
    const count = 31;
    for (const index of [0, 7, 8, 30]) {
      const cell = galleryCell(index, count);
      expect(galleryHit(cell.x + cell.w / 2, cell.y + cell.h / 2, count)).toBe(index);
    }
  });

  it("returns -1 outside the gallery and on empty trailing cells", () => {
    expect(galleryHit(0, 0, 31)).toBe(-1);
    const empty = galleryCell(31, 31);
    expect(galleryHit(empty.x + 1, empty.y + 1, 31)).toBe(-1);
  });

  it("cells tile the gallery exactly", () => {
    const last = galleryCell(31, 32);
    expect(last.x + last.w).toBeCloseTo(GALLERY.x + GALLERY.w, 9);
    expect(last.y + last.h).toBeCloseTo(GALLERY.y + GALLERY.h, 9);
    expect(contains(GALLERY, GALLERY.x, GALLERY.y)).toBe(true);
    expect(contains(GALLERY, GALLERY.x + GALLERY.w, GALLERY.y)).toBe(false);
  });
});
