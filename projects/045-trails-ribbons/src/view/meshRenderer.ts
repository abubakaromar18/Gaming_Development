import type { RibbonMesh } from "../core";

export type Rgb = readonly [number, number, number];

export interface DrawOptions {
  readonly color: Rgb;
  /** Additive blending: overlapping trails brighten like light instead of covering each other. */
  readonly additive: boolean;
  /** Outline every triangle so the strip structure is visible. */
  readonly wireframe: boolean;
}

/** Quads are grouped into this many opacity levels; see drawMesh. */
const ALPHA_LEVELS = 24;

/**
 * Canvas 2D has no triangle-strip primitive or per-vertex colour. Filling
 * each quad separately leaves anti-aliased seams between neighbours, which
 * additive blending turns into bright stripes. Instead every quad is
 * assigned to one of ALPHA_LEVELS opacity buckets (from the mean alpha of
 * its four vertices) and each bucket is filled as a single path: overlapping
 * quads inside one path are covered once, so the only seams left are the
 * few between buckets. A WebGL renderer would skip all of this and upload
 * `positions`, `alphas`, and `indices` directly.
 */
export function drawMesh(ctx: CanvasRenderingContext2D, mesh: RibbonMesh, options: DrawOptions): void {
  if (mesh.vertexCount < 4) return;
  const { positions: pos, alphas, indices } = mesh;
  const buckets: number[][] = Array.from({ length: ALPHA_LEVELS }, () => []);
  for (let t = 0; t < indices.length; t += 6) {
    // Each quad is the triangle pair (v, v+1, v+2) and (v+2, v+1, v+3).
    const v = indices[t]!;
    const alpha = (alphas[v]! + alphas[v + 1]! + alphas[v + 2]! + alphas[v + 3]!) / 4;
    const level = Math.round(alpha * ALPHA_LEVELS);
    if (level > 0) buckets[level - 1]!.push(v);
  }

  const [r, g, b] = options.color;
  const corner = (k: number): [number, number] => [pos[k * 2]!, pos[k * 2 + 1]!];
  ctx.save();
  ctx.globalCompositeOperation = options.additive ? "lighter" : "source-over";
  buckets.forEach((quads, i) => {
    if (quads.length === 0) return;
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${((i + 1) / ALPHA_LEVELS).toFixed(3)})`;
    ctx.beginPath();
    for (const v of quads) {
      ctx.moveTo(...corner(v));
      ctx.lineTo(...corner(v + 2));
      ctx.lineTo(...corner(v + 3));
      ctx.lineTo(...corner(v + 1));
      ctx.closePath();
    }
    ctx.fill("nonzero");
  });
  ctx.restore();
  if (options.wireframe) drawWireframe(ctx, mesh);
}

function drawWireframe(ctx: CanvasRenderingContext2D, mesh: RibbonMesh): void {
  const { positions: pos, indices } = mesh;
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
    ctx.moveTo(pos[a * 2]!, pos[a * 2 + 1]!);
    ctx.lineTo(pos[b * 2]!, pos[b * 2 + 1]!);
    ctx.lineTo(pos[c * 2]!, pos[c * 2 + 1]!);
    ctx.closePath();
  }
  ctx.stroke();
  ctx.restore();
}
