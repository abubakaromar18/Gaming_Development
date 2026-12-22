import { MAX_COLORS, type SwapTable } from "./palette";

/**
 * An 8-bit indexed framebuffer: one palette index per pixel.
 *
 * This is the whole "video memory" of the demo: 320×180 bytes, uploaded to the
 * GPU each frame as an R8UI texture. Drawing operations clip to the surface,
 * so callers can draw partly off-screen sprites without bounds checks.
 */
export class IndexedSurface {
  readonly pixels: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
      throw new RangeError(`surface must be at least 1×1 whole pixels, got ${width}×${height}`);
    }
    this.pixels = new Uint8Array(width * height);
  }

  /**
   * Builds a sprite from text rows. Each character is looked up in `legend`;
   * `.` is transparent (index 0). Handy for small hand-made pixel art in code.
   */
  static fromRows(rows: readonly string[], legend: Readonly<Record<string, number>>): IndexedSurface {
    const width = rows[0]?.length ?? 0;
    if (rows.length === 0 || width === 0) throw new RangeError("sprite needs at least one non-empty row");
    const s = new IndexedSurface(width, rows.length);
    rows.forEach((row, y) => {
      if (row.length !== width) throw new RangeError(`sprite row ${y} is ${row.length} wide, expected ${width}`);
      for (let x = 0; x < width; x++) {
        const ch = row[x]!;
        if (ch === ".") continue;
        const index = legend[ch];
        if (index === undefined) throw new RangeError(`sprite row ${y} uses "${ch}", which isn't in the legend`);
        s.set(x, y, index);
      }
    });
    return s;
  }

  get(x: number, y: number): number {
    if (!this.contains(x, y)) throw new RangeError(`(${x}, ${y}) is outside ${this.width}×${this.height}`);
    return this.pixels[y * this.width + x]!;
  }

  contains(x: number, y: number): boolean {
    return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** Sets one pixel; off-surface writes are ignored. */
  set(x: number, y: number, index: number): void {
    checkIndex(index);
    if (this.contains(x, y)) this.pixels[y * this.width + x] = index;
  }

  clear(index: number): void {
    checkIndex(index);
    this.pixels.fill(index);
  }

  fillRect(x: number, y: number, w: number, h: number, index: number): void {
    checkIndex(index);
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.width, Math.round(x + w));
    const y1 = Math.min(this.height, Math.round(y + h));
    for (let yy = y0; yy < y1; yy++) this.pixels.fill(index, yy * this.width + x0, yy * this.width + Math.max(x0, x1));
  }

  /**
   * A filled disc. Testing against radius + ½ rather than the radius gives the
   * rounder outline pixel artists draw by hand, instead of a pointy diamond at
   * small sizes.
   */
  fillCircle(cx: number, cy: number, radius: number, index: number): void {
    checkIndex(index);
    const r2 = (radius + 0.5) ** 2;
    for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
      for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) this.set(x, y, index);
      }
    }
  }

  /**
   * Copies a sprite at a whole-pixel position. Pixels equal to `transparent`
   * are skipped *before* the swap table, so a swap can't make holes.
   */
  blit(sprite: IndexedSurface, x: number, y: number, options: BlitOptions = {}): void {
    const { flipX = false, flipY = false, swap, transparent = 0 } = options;
    const ox = Math.round(x);
    const oy = Math.round(y);
    for (let sy = 0; sy < sprite.height; sy++) {
      const ty = oy + sy;
      if (ty < 0 || ty >= this.height) continue;
      const ry = flipY ? sprite.height - 1 - sy : sy;
      for (let sx = 0; sx < sprite.width; sx++) {
        const tx = ox + sx;
        if (tx < 0 || tx >= this.width) continue;
        const rx = flipX ? sprite.width - 1 - sx : sx;
        const index = sprite.pixels[ry * sprite.width + rx]!;
        if (index === transparent) continue;
        this.pixels[ty * this.width + tx] = swap ? swap[index]! : index;
      }
    }
  }
}

export interface BlitOptions {
  readonly flipX?: boolean;
  readonly flipY?: boolean;
  readonly swap?: SwapTable;
  readonly transparent?: number;
}

function checkIndex(index: number): void {
  if (!Number.isInteger(index) || index < 0 || index >= MAX_COLORS) {
    throw new RangeError(`palette index must be 0–255, got ${index}`);
  }
}

const BAYER_4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;

/**
 * Ordered-dither threshold for a pixel, in [0, 1). Comparing a coverage value
 * against it gives a fixed, tiling 4×4 pattern: the classic way pixel art fakes
 * an in-between shade with two palette colours. CRT blur used to blend those
 * patterns into a smooth tone, which is one reason dithered art looks better
 * with the CRT pass on.
 */
export function bayer4(x: number, y: number): number {
  return BAYER_4[(y & 3) * 4 + (x & 3)]! / 16;
}
