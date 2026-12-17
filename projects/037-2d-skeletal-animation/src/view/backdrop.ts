/** Dusk street: gradient sky, parallax rooftops, and ground marks that reveal foot sliding. */
import type { Camera } from "./camera";

const TILE = 24;

export function drawBackdrop(ctx: CanvasRenderingContext2D, camera: Camera): void {
  const { width, height, groundY, zoom } = camera;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const sky = ctx.createLinearGradient(0, 0, 0, groundY);
  sky.addColorStop(0, "#20243d");
  sky.addColorStop(0.65, "#574766");
  sky.addColorStop(1, "#b76e6a");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, groundY);

  drawRooftops(ctx, camera, { parallax: 0.2, spacing: 130, baseHeight: 150, color: "#463d5c" });
  drawRooftops(ctx, camera, { parallax: 0.45, spacing: 190, baseHeight: 80, color: "#322c48" });

  ctx.fillStyle = "#231f33";
  ctx.fillRect(0, groundY, width, height - groundY);
  ctx.fillStyle = "#3b3550";
  const step = TILE * zoom;
  const offset = positiveModulo(camera.x * zoom - width / 2, step * 2);
  for (let x = -offset; x < width; x += step * 2) ctx.fillRect(x, groundY, step, 7);
}

interface Rooftops {
  readonly parallax: number;
  readonly spacing: number;
  readonly baseHeight: number;
  readonly color: string;
}

function drawRooftops(ctx: CanvasRenderingContext2D, camera: Camera, row: Rooftops): void {
  const scroll = camera.x * camera.zoom * row.parallax;
  ctx.fillStyle = row.color;
  const first = Math.floor(scroll / row.spacing);
  const count = Math.ceil(camera.width / row.spacing) + 1;
  for (let i = first; i <= first + count; i++) {
    const x = i * row.spacing - scroll;
    // Any fixed integer pattern works: houses only need to look uneven.
    const roof = camera.groundY - row.baseHeight - positiveModulo(i * 37, 60);
    const w = row.spacing * 0.8;
    ctx.beginPath();
    ctx.moveTo(x, camera.groundY);
    ctx.lineTo(x, roof);
    ctx.lineTo(x + w / 2, roof - 34);
    ctx.lineTo(x + w, roof);
    ctx.lineTo(x + w, camera.groundY);
    ctx.fill();
  }
}

const positiveModulo = (value: number, by: number): number => ((value % by) + by) % by;
