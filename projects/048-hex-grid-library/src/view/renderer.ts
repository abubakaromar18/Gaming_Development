/**
 * Canvas 2D drawing. Reads library state, never changes it.
 * Every tile is a polygon from `polygonCorners`, so the same code draws both orientations.
 */
import {
  hexKey,
  hexToPixel,
  lerp,
  parseHexKey,
  polygonCorners,
  type Explorer,
  type Hex,
  type Layout,
  type Overlay,
  type Point,
  type Terrain,
} from "../core";

export const TERRAIN_COLORS: Readonly<Record<Terrain, string>> = {
  water: "#2b5d8a",
  sand: "#d8c78f",
  grass: "#6fae55",
  forest: "#2f6b3a",
  hills: "#a08a5c",
  mountain: "#6d6a73",
};

const OVERLAY_COLORS: Readonly<Record<Overlay["mode"], string>> = {
  line: "rgba(255, 214, 92, 0.65)",
  ring: "rgba(255, 140, 90, 0.65)",
  range: "rgba(120, 200, 255, 0.45)",
  path: "rgba(255, 245, 160, 0.7)",
  reach: "rgba(90, 160, 255, 0.45)",
  fov: "rgba(0, 0, 0, 0)",
};

export interface DrawOptions {
  readonly showCoords: boolean;
}

function tracePolygon(ctx: CanvasRenderingContext2D, corners: readonly Point[]): void {
  ctx.beginPath();
  ctx.moveTo(corners[0]!.x, corners[0]!.y);
  for (let i = 1; i < corners.length; i++) ctx.lineTo(corners[i]!.x, corners[i]!.y);
  ctx.closePath();
}

function fillHex(ctx: CanvasRenderingContext2D, layout: Layout, h: Hex, fill: string): void {
  tracePolygon(ctx, polygonCorners(layout, h));
  ctx.fillStyle = fill;
  ctx.fill();
}

export function drawExplorer(ctx: CanvasRenderingContext2D, layout: Layout, explorer: Explorer, options: DrawOptions): void {
  const { width, height } = ctx.canvas;
  ctx.fillStyle = "#0b0e18";
  ctx.fillRect(0, 0, width, height);

  const overlay = explorer.overlay();
  const visible = overlay.mode === "fov" ? new Set(overlay.hexes.map(hexKey)) : null;
  const size = Math.min(layout.size.x, layout.size.y);

  for (const [h, terrain] of explorer.world.tiles.entries()) {
    const corners = polygonCorners(layout, h);
    tracePolygon(ctx, corners);
    ctx.fillStyle = TERRAIN_COLORS[terrain];
    ctx.fill();
    if (visible && !visible.has(hexKey(h))) {
      ctx.fillStyle = "rgba(5, 7, 14, 0.72)";
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(0, 0, 0, 0.28)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  for (const h of overlay.hexes) fillHex(ctx, layout, h, OVERLAY_COLORS[overlay.mode]);

  if (overlay.mode === "line" || overlay.mode === "path") drawPolyline(ctx, overlay.hexes.map((h) => hexToPixel(layout, h)));

  ctx.font = `${Math.max(9, size * 0.36)}px ui-monospace, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [key, text] of overlay.labels) {
    const c = hexToPixel(layout, parseHexKey(key));
    ctx.fillStyle = "#0b0e18";
    ctx.fillText(text, c.x, c.y);
  }

  if (options.showCoords) {
    ctx.font = `${Math.max(7, size * 0.26)}px ui-monospace, monospace`;
    ctx.fillStyle = "rgba(10, 12, 20, 0.7)";
    for (const h of explorer.world.tiles.hexes()) {
      const c = hexToPixel(layout, h);
      ctx.fillText(`${h.q},${h.r}`, c.x, c.y + size * 0.45);
    }
  }

  const hovered = explorer.hovered;
  if (hovered) {
    tracePolygon(ctx, polygonCorners(layout, hovered));
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  const pose = explorer.unitPose();
  const at = hexToPixel(layout, lerp(pose.from, pose.to, pose.t));
  ctx.beginPath();
  ctx.arc(at.x, at.y, size * 0.42, 0, Math.PI * 2);
  ctx.fillStyle = "#f4f1ff";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#e0465f";
  ctx.stroke();
}

function drawPolyline(ctx: CanvasRenderingContext2D, points: readonly Point[]): void {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0]!.x, points[0]!.y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i]!.x, points[i]!.y);
  ctx.strokeStyle = "rgba(20, 20, 30, 0.8)";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 5]);
  ctx.stroke();
  ctx.setLineDash([]);
}
