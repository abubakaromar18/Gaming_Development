/**
 * Canvas drawing for the playground. Everything here reads plain state
 * objects that tweens write into; nothing here knows about time.
 */
import type { Easing } from "../core/easing";
import { CANVAS, galleryCell, type Rect } from "./layout";

const COLORS = {
  bg: "#0b0d12",
  panel: "#141824",
  border: "#262c3d",
  text: "#cfd6e4",
  dim: "#6b7489",
  accent: "#ffb547",
  curve: "#5fa8ff",
  guide: "#2a3145",
} as const;

export interface Ball {
  x: number;
  y: number;
}

export interface Card {
  x: number;
  scale: number;
  angle: number;
  hue: number;
  alpha: number;
}

export interface TimelineView {
  playhead: number;
  labels: readonly { name: string; at: number }[];
  paused: boolean;
}

export function clear(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, CANVAS.w, CANVAS.h);
}

export function drawPanel(ctx: CanvasRenderingContext2D, r: Rect, title: string, hint: string): void {
  ctx.fillStyle = COLORS.panel;
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.font = "13px ui-monospace, monospace";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = COLORS.text;
  ctx.fillText(title, r.x + 2, r.y - 6);
  ctx.fillStyle = COLORS.dim;
  const width = ctx.measureText(hint).width;
  ctx.fillText(hint, r.x + r.w - width - 2, r.y - 6);
}

/**
 * One small plot per easing. The vertical range leaves room above and below
 * [0, 1] so back and elastic overshoot stays visible. A dot rides each curve
 * at the shared `phase`, and a bar on the right shows the raw output, which
 * is what the eye actually sees on a moving sprite.
 */
export function drawGallery(
  ctx: CanvasRenderingContext2D,
  entries: readonly (readonly [string, Easing])[],
  selected: number,
  phase: number,
): void {
  entries.forEach(([name, ease], i) => {
    const cell = galleryCell(i, entries.length);
    const pad = 8;
    const plot = { x: cell.x + pad, y: cell.y + 16, w: cell.w - pad * 2 - 8, h: cell.h - 26 };
    const toY = (v: number) => plot.y + plot.h * (1 - (v + 0.3) / 1.6);

    if (i === selected) {
      ctx.fillStyle = "#1f2638";
      ctx.fillRect(cell.x + 2, cell.y + 2, cell.w - 4, cell.h - 4);
    }
    ctx.fillStyle = i === selected ? COLORS.accent : COLORS.dim;
    ctx.font = "9px ui-monospace, monospace";
    ctx.textBaseline = "top";
    ctx.fillText(name, cell.x + pad, cell.y + 4, cell.w - pad * 2);

    ctx.strokeStyle = COLORS.guide;
    ctx.beginPath();
    ctx.moveTo(plot.x, toY(0));
    ctx.lineTo(plot.x + plot.w, toY(0));
    ctx.moveTo(plot.x, toY(1));
    ctx.lineTo(plot.x + plot.w, toY(1));
    ctx.stroke();

    ctx.strokeStyle = i === selected ? COLORS.accent : COLORS.curve;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const steps = 48;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = plot.x + t * plot.w;
      const py = toY(ease(t));
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.lineWidth = 1;

    const value = ease(phase);
    ctx.fillStyle = COLORS.text;
    ctx.beginPath();
    ctx.arc(plot.x + phase * plot.w, toY(value), 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = i === selected ? COLORS.accent : COLORS.curve;
    ctx.fillRect(plot.x + plot.w + 4, toY(value) - 2, 4, 4);
  });
}

export function drawStage(ctx: CanvasRenderingContext2D, ball: Ball, target: Ball | null, slowMo: boolean): void {
  if (target) {
    ctx.strokeStyle = COLORS.dim;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(target.x, target.y, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.fillStyle = COLORS.accent;
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, 12, 0, Math.PI * 2);
  ctx.fill();
  if (slowMo) {
    ctx.fillStyle = COLORS.dim;
    ctx.font = "11px ui-monospace, monospace";
    ctx.textBaseline = "top";
    ctx.fillText("timeScale 0.25", ball.x - 40, ball.y + 18);
  }
}

export function drawTimeline(
  ctx: CanvasRenderingContext2D,
  r: Rect,
  card: Card,
  flash: number,
  view: TimelineView,
): void {
  const cy = r.y + 78;
  ctx.save();
  ctx.translate(r.x + 40 + card.x, cy);
  ctx.rotate(card.angle);
  ctx.scale(card.scale, card.scale);
  ctx.globalAlpha = Math.max(0, Math.min(1, card.alpha));
  ctx.fillStyle = `hsl(${card.hue} 80% 62%)`;
  ctx.beginPath();
  ctx.roundRect(-22, -22, 44, 44, 8);
  ctx.fill();
  ctx.restore();

  if (flash > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${0.25 * flash})`;
    ctx.fillRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
  }

  // Track with label ticks and the playhead.
  const track = { x: r.x + 20, y: r.y + r.h - 34, w: r.w - 40 };
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(track.x, track.y);
  ctx.lineTo(track.x + track.w, track.y);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.font = "10px ui-monospace, monospace";
  ctx.textBaseline = "top";
  for (const label of view.labels) {
    const lx = track.x + label.at * track.w;
    ctx.fillStyle = COLORS.dim;
    ctx.fillRect(lx - 1, track.y - 8, 2, 16);
    ctx.fillText(label.name, lx - 10, track.y + 10);
  }
  ctx.fillStyle = view.paused ? COLORS.text : COLORS.accent;
  ctx.beginPath();
  ctx.arc(track.x + view.playhead * track.w, track.y, 6, 0, Math.PI * 2);
  ctx.fill();
  if (view.paused) {
    ctx.fillStyle = COLORS.text;
    ctx.fillText("paused · ← → to scrub", r.x + r.w - 160, r.y + 8);
  }
}

export function drawStagger(ctx: CanvasRenderingContext2D, r: Rect, dots: readonly { y: number }[], origin: string): void {
  const gap = (r.w - 40) / Math.max(1, dots.length - 1);
  const base = r.y + r.h - 40;
  const lift = r.h - 80;
  dots.forEach((dot, i) => {
    const x = r.x + 20 + i * gap;
    const y = base - dot.y * lift;
    ctx.fillStyle = `hsl(${200 + dot.y * 60} 75% ${50 + dot.y * 20}%)`;
    ctx.beginPath();
    ctx.arc(x, y, 5 + dot.y * 4, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.fillStyle = COLORS.dim;
  ctx.font = "11px ui-monospace, monospace";
  ctx.textBaseline = "top";
  ctx.fillText(`from: ${origin}`, r.x + 10, r.y + 8);
}
