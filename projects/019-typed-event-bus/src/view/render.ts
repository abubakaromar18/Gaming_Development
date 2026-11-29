/**
 * Canvas renderer. Reads the game view, the HUD snapshot, and (optionally)
 * the event log, and draws them. It subscribes to nothing and changes nothing.
 * Every shape is procedural: stars are polygons, rocks are jagged polygons
 * whose outline is derived from the object id, the sky is seeded dots.
 */
import type { GameConfig } from "../core/config";
import type { GameView } from "../core/game";
import { mulberry32 } from "../core/rng";
import type { HudSnapshot, Tone } from "../systems/hud";

const COLORS = {
  sky: "#0a0d18",
  dust: "#2b3352",
  basket: "#7ee0ff",
  basketBlink: "#ff6b6b",
  star: "#ffe66d",
  golden: "#ffb347",
  rock: "#8d7b6b",
  text: "#e6ebf5",
  dim: "#7f8aa3",
  tone: { good: "#9cff8a", gold: "#ffb347", bad: "#ff6b6b" } satisfies Record<Tone, string>,
};

export interface Overlay {
  readonly lines: readonly string[] | null;
  readonly audioOn: boolean;
}

export function createRenderer(ctx: CanvasRenderingContext2D, config: GameConfig) {
  const sky = makeSky(config, 90);

  return function draw(game: GameView, hud: HudSnapshot, overlay: Overlay): void {
    const { width, height } = config;
    ctx.fillStyle = COLORS.sky;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = COLORS.dust;
    for (const dot of sky) ctx.fillRect(dot.x, (dot.y + game.elapsed * dot.speed) % height, dot.size, dot.size);

    for (const object of game.objects) {
      if (object.kind === "rock") drawRock(ctx, object.x, object.y, config.objectRadius, object.id);
      else drawStar(ctx, object.x, object.y, config.objectRadius, object.kind === "golden" ? COLORS.golden : COLORS.star, game.elapsed + object.id);
    }

    const blink = game.invulnerable > 0 && Math.floor(game.invulnerable * 12) % 2 === 0;
    ctx.fillStyle = blink ? COLORS.basketBlink : COLORS.basket;
    const bx = game.basketX - config.basketWidth / 2;
    ctx.fillRect(bx, config.basketY, config.basketWidth, config.basketHeight);
    ctx.fillRect(bx, config.basketY - 8, 5, 8);
    ctx.fillRect(bx + config.basketWidth - 5, config.basketY - 8, 5, 8);

    ctx.textAlign = "center";
    ctx.font = "bold 15px ui-monospace, monospace";
    for (const popup of hud.popups) {
      ctx.globalAlpha = 1 - popup.progress;
      ctx.fillStyle = COLORS.tone[popup.tone];
      ctx.fillText(popup.text, popup.x, popup.y - 40 * popup.progress - 14);
    }
    ctx.globalAlpha = 1;

    if (hud.flash > 0) {
      ctx.fillStyle = `rgba(255, 70, 70, ${0.35 * hud.flash})`;
      ctx.fillRect(0, 0, width, height);
    }

    ctx.textAlign = "left";
    ctx.fillStyle = COLORS.text;
    ctx.font = "bold 22px ui-monospace, monospace";
    ctx.fillText(String(hud.score).padStart(6, "0"), 14, 32);
    ctx.font = "13px ui-monospace, monospace";
    ctx.fillStyle = COLORS.dim;
    ctx.fillText(`best ${hud.best}`, 14, 52);
    if (hud.multiplier > 1) {
      ctx.fillStyle = COLORS.golden;
      ctx.font = "bold 16px ui-monospace, monospace";
      ctx.fillText(`x${hud.multiplier}`, 112, 32);
    }
    ctx.textAlign = "right";
    ctx.fillStyle = COLORS.basketBlink;
    ctx.font = "18px ui-monospace, monospace";
    ctx.fillText("♥".repeat(hud.lives), width - 14, 30);
    ctx.fillStyle = COLORS.dim;
    ctx.font = "13px ui-monospace, monospace";
    ctx.fillText(`wave ${hud.wave} · sound ${overlay.audioOn ? "on" : "off"}`, width - 14, 52);

    ctx.textAlign = "center";
    if (hud.banner) {
      ctx.fillStyle = COLORS.text;
      ctx.font = "bold 34px ui-monospace, monospace";
      ctx.fillText(hud.banner, width / 2, height * 0.38);
    }
    if (hud.paused) centerText(ctx, config, ["PAUSED", "P to resume"]);
    if (hud.result) {
      centerText(ctx, config, [
        "GAME OVER",
        `score ${hud.result.score} · wave ${hud.result.wave}`,
        hud.result.newBest ? "NEW HIGH SCORE!" : `best ${hud.best}`,
        "SPACE to play again",
      ]);
    }
    if (game.phase === "idle") centerText(ctx, config, ["COMET CATCHER", "←/→ or A/D to move", "SPACE to start"]);

    if (overlay.lines) {
      ctx.textAlign = "left";
      ctx.font = "11px ui-monospace, monospace";
      ctx.fillStyle = "rgba(10, 13, 24, 0.78)";
      ctx.fillRect(8, 64, width - 16, 16 + overlay.lines.length * 14);
      ctx.fillStyle = COLORS.basket;
      overlay.lines.forEach((line, i) => ctx.fillText(line, 14, 82 + i * 14));
    }
  };
}

function centerText(ctx: CanvasRenderingContext2D, config: GameConfig, lines: readonly string[]): void {
  ctx.fillStyle = "rgba(10, 13, 24, 0.7)";
  ctx.fillRect(0, config.height / 2 - 60, config.width, 40 + lines.length * 26);
  lines.forEach((line, i) => {
    ctx.fillStyle = i === 0 ? COLORS.text : COLORS.dim;
    ctx.font = i === 0 ? "bold 30px ui-monospace, monospace" : "15px ui-monospace, monospace";
    ctx.fillText(line, config.width / 2, config.height / 2 - 24 + i * 28);
  });
}

function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, spin: number): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = spin * 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? r : r * 0.45;
    ctx.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fill();
}

function drawRock(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, id: number): void {
  const rng = mulberry32(id * 7919);
  ctx.fillStyle = COLORS.rock;
  ctx.beginPath();
  for (let i = 0; i < 9; i++) {
    const angle = (i / 9) * Math.PI * 2;
    const radius = r * (0.75 + rng() * 0.35);
    ctx.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fill();
}

function makeSky(config: GameConfig, count: number) {
  const rng = mulberry32(1234);
  return Array.from({ length: count }, () => ({
    x: rng() * config.width,
    y: rng() * config.height,
    size: rng() < 0.2 ? 2 : 1,
    speed: 6 + rng() * 18,
  }));
}
