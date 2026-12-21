import { clamp, type Rect } from "./math";
import { segmentBounds, type Segment } from "./segment";

/**
 * Uniform-grid spatial hash over segments. A light only needs the walls inside
 * its radius, and the intersection splitter only needs nearby pairs; both ask
 * the grid instead of scanning every segment.
 *
 * Each segment is filed in every cell its bounding box touches, so a query may
 * return segments that only nearly overlap: callers treat the result as
 * candidates. Results are de-duplicated with a per-query stamp instead of a Set,
 * so a query allocates nothing beyond its output.
 */
export class SegmentGrid {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: number[][];
  private stamps = new Uint32Array(0);
  private queryId = 0;
  private items: readonly Segment[] = [];

  constructor(
    private readonly bounds: Rect,
    private readonly cellSize: number,
  ) {
    if (!(cellSize > 0)) throw new RangeError(`cellSize must be positive, got ${cellSize}`);
    this.cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / cellSize));
    this.rows = Math.max(1, Math.ceil((bounds.maxY - bounds.minY) / cellSize));
    this.cells = Array.from({ length: this.cols * this.rows }, () => []);
  }

  get segments(): readonly Segment[] {
    return this.items;
  }

  /** Replaces the contents. Segments outside the bounds are filed in the border cells. */
  build(segments: readonly Segment[]): void {
    for (const cell of this.cells) cell.length = 0;
    this.items = segments;
    if (this.stamps.length < segments.length) this.stamps = new Uint32Array(segments.length);
    else this.stamps.fill(0, 0, segments.length);
    this.queryId = 0;
    segments.forEach((s, index) => {
      const b = segmentBounds(s);
      this.forEachCell(b, (cell) => cell.push(index));
    });
  }

  /** Indices of segments whose cells overlap `area`, each once, appended to `out`. */
  query(area: Rect, out: number[] = []): number[] {
    this.queryId = (this.queryId + 1) >>> 0;
    if (this.queryId === 0) {
      this.stamps.fill(0);
      this.queryId = 1;
    }
    const id = this.queryId;
    this.forEachCell(area, (cell) => {
      for (const index of cell) {
        if (this.stamps[index] !== id) {
          this.stamps[index] = id;
          out.push(index);
        }
      }
    });
    return out;
  }

  private forEachCell(area: Rect, visit: (cell: number[]) => void): void {
    const { minX, minY } = this.bounds;
    const c0 = clamp(Math.floor((area.minX - minX) / this.cellSize), 0, this.cols - 1);
    const c1 = clamp(Math.floor((area.maxX - minX) / this.cellSize), 0, this.cols - 1);
    const r0 = clamp(Math.floor((area.minY - minY) / this.cellSize), 0, this.rows - 1);
    const r1 = clamp(Math.floor((area.maxY - minY) / this.cellSize), 0, this.rows - 1);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) visit(this.cells[r * this.cols + c]!);
    }
  }
}
