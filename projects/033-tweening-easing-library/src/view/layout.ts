/**
 * Screen layout for the playground: pure rectangles and hit tests, so the
 * drawing code and the input code agree on where everything is.
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const CANVAS = { w: 1000, h: 640 } as const;

export const GALLERY: Rect = { x: 16, y: 40, w: 560, h: 360 };
export const GALLERY_COLS = 8;
export const STAGE: Rect = { x: 596, y: 40, w: 388, h: 360 };
export const TIMELINE: Rect = { x: 16, y: 430, w: 560, h: 194 };
export const STAGGER: Rect = { x: 596, y: 430, w: 388, h: 194 };

export function contains(r: Rect, px: number, py: number): boolean {
  return px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h;
}

/** The rectangle of gallery cell `index`, laid out in rows of GALLERY_COLS. */
export function galleryCell(index: number, count: number): Rect {
  const rows = Math.ceil(count / GALLERY_COLS);
  const w = GALLERY.w / GALLERY_COLS;
  const h = GALLERY.h / rows;
  return { x: GALLERY.x + (index % GALLERY_COLS) * w, y: GALLERY.y + Math.floor(index / GALLERY_COLS) * h, w, h };
}

/** Which gallery cell is under the pointer, or -1. */
export function galleryHit(px: number, py: number, count: number): number {
  if (!contains(GALLERY, px, py)) return -1;
  const rows = Math.ceil(count / GALLERY_COLS);
  const col = Math.floor(((px - GALLERY.x) / GALLERY.w) * GALLERY_COLS);
  const row = Math.floor(((py - GALLERY.y) / GALLERY.h) * rows);
  const index = row * GALLERY_COLS + col;
  return index < count ? index : -1;
}
