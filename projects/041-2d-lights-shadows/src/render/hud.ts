import type { CasterStats } from "../core";
import type { GamePhase } from "../game/stealthGame";

export interface HudState {
  readonly levelName: string;
  readonly seed: number;
  readonly gemsTaken: number;
  readonly gemsTotal: number;
  readonly detection: number;
  readonly exposure: number;
  readonly phase: GamePhase;
  readonly paused: boolean;
  readonly quality: string;
  readonly hdr: boolean;
  readonly stats: Readonly<CasterStats>;
  readonly castMs: number;
  readonly triangles: number;
  readonly fps: number;
  /** Seconds since the last gem, for a brief flash; Infinity if none yet. */
  readonly sinceGem: number;
}

/** Text and meters on a 2D canvas stacked over the WebGL canvas. */
export function drawHud(ctx: CanvasRenderingContext2D, s: HudState): void {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  ctx.font = "16px ui-monospace, monospace";
  ctx.textBaseline = "top";

  panel(ctx, 16, 16, 300, 92);
  ctx.fillStyle = "#e9e2d0";
  ctx.fillText(`${s.levelName}  ·  seed ${s.seed}`, 28, 26);
  ctx.fillStyle = s.sinceGem < 0.6 ? "#9ff3ff" : "#7fd9ea";
  ctx.fillText(`gems ${"◆".repeat(s.gemsTaken)}${"◇".repeat(s.gemsTotal - s.gemsTaken)}`, 28, 50);
  ctx.fillStyle = "#cfc6b4";
  ctx.fillText("seen", 28, 78);
  meter(ctx, 80, 80, 220, 12, s.detection, s.detection > 0.66 ? "#ff5a4a" : s.detection > 0.33 ? "#ffb040" : "#e8d080");
  if (s.exposure > 0) {
    ctx.fillStyle = "rgba(255,240,200,0.8)";
    ctx.fillRect(80 + 220 * Math.min(1, s.exposure), 76, 2, 20);
  }

  const lines = [
    `${s.fps.toFixed(0)} fps · ${s.quality}${s.hdr ? " · HDR" : ""}`,
    `${s.stats.lights} lights → ${s.stats.polygons} polygons`,
    `${s.stats.segments} occluder segments`,
    `${(s.stats.segmentsSwept / Math.max(1, s.stats.polygons)).toFixed(0)} swept per polygon after culling`,
    `${s.stats.vertices} vertices · ${s.triangles} triangles`,
    `visibility ${s.castMs.toFixed(2)} ms/frame`,
  ];
  panel(ctx, width - 16 - 380, 16, 380, 18 + lines.length * 20);
  ctx.fillStyle = "#b8c4d8";
  lines.forEach((l, i) => ctx.fillText(l, width - 16 - 368, 26 + i * 20));

  const banner =
    s.phase === "caught"
      ? ["SPOTTED", "R to try again · N for a new layout"]
      : s.phase === "won"
        ? ["VAULT CLEARED", "N for a new layout"]
        : s.paused
          ? ["PAUSED", "P to resume"]
          : null;
  if (banner) {
    ctx.textAlign = "center";
    panel(ctx, width / 2 - 240, height / 2 - 60, 480, 110);
    ctx.font = "bold 40px ui-monospace, monospace";
    ctx.fillStyle = s.phase === "caught" ? "#ff6a5a" : "#f3e3b0";
    ctx.fillText(banner[0]!, width / 2, height / 2 - 44);
    ctx.font = "16px ui-monospace, monospace";
    ctx.fillStyle = "#e9e2d0";
    ctx.fillText(banner[1]!, width / 2, height / 2 + 14);
    ctx.textAlign = "left";
  }
}

function panel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = "rgba(8, 8, 14, 0.62)";
  ctx.fillRect(x, y, w, h);
}

function meter(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, v: number, color: string): void {
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * Math.max(0, Math.min(1, v)), h);
}
