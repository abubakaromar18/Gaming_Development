import { MAX_COLORS, MISSING_COLOR, PaletteError, type Rgb } from "./palette";

/**
 * A palette per scanline, packed as a 256×height RGBA texture.
 *
 * The Amiga's copper and the SNES's HDMA could rewrite palette registers
 * while the beam was moving down the screen, so each line could have its own
 * colours. One index painted across the whole sky became a smooth gradient of
 * hundreds of colours, and water below a horizon could be tinted differently
 * from the land above it. Here the shader looks up
 * `palette[index, row]` instead of `palette[index]`, which recreates the trick
 * exactly; uploading 180 rows of 256 colours is under 200 KB per frame.
 */
export class PaletteImage {
  readonly width = MAX_COLORS;
  /** RGBA8, row-major, row 0 is the top scanline. */
  readonly data: Uint8Array;

  constructor(readonly height: number) {
    if (!Number.isInteger(height) || height < 1) throw new PaletteError(`palette image height must be ≥ 1, got ${height}`);
    this.data = new Uint8Array(this.width * height * 4);
    for (let y = 0; y < height; y++) this.setRow(y, []);
  }

  /** Writes one scanline's palette; slots past `colors.length` become MISSING_COLOR. */
  setRow(y: number, colors: readonly Rgb[]): void {
    if (!Number.isInteger(y) || y < 0 || y >= this.height) throw new PaletteError(`row ${y} outside 0–${this.height - 1}`);
    if (colors.length > MAX_COLORS) throw new PaletteError(`${colors.length} colours exceed ${MAX_COLORS}`);
    let o = y * this.width * 4;
    for (let i = 0; i < this.width; i++, o += 4) {
      const c = colors[i] ?? MISSING_COLOR;
      this.data[o] = c[0];
      this.data[o + 1] = c[1];
      this.data[o + 2] = c[2];
      this.data[o + 3] = 255;
    }
  }

  colorAt(index: number, y: number): Rgb {
    const o = (y * this.width + index) * 4;
    return [this.data[o]!, this.data[o + 1]!, this.data[o + 2]!];
  }
}
