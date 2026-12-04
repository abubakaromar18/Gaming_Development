/**
 * Canvas renderer. Reads game state and draws it; never changes it.
 * Everything is drawn procedurally: no sprites or image assets.
 */
import type { Dir, Tile } from "./core/direction";
import type { PacmanGame } from "./core/game";
import { cellAt, type Maze } from "./core/maze";
import { inkyPivot, GHOST_NAMES, type GhostName } from "./core/targeting";
import { occupiedTile, type Point } from "./core/motion";
import { phaseRemaining } from "./core/schedule";

export const TILE = 20;
/** Extra rows above and below the maze so off-maze scatter targets stay visible. */
export const MARGIN_TOP = 3;
export const MARGIN_BOTTOM = 2;

export function canvasSize(maze: Maze): { width: number; height: number } {
  return { width: maze.width * TILE, height: (maze.height + MARGIN_TOP + MARGIN_BOTTOM) * TILE };
}

const COLORS: Readonly<Record<GhostName, string>> = {
  blinky: "#ff4d4d",
  pinky: "#ffa6d9",
  inky: "#4de8ff",
  clyde: "#ffb347",
};

const ANGLE: Readonly<Record<Dir, number>> = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };

export interface ViewOptions {
  readonly showTargets: boolean;
  /** Presentation clock in seconds, for animation only. */
  readonly time: number;
  readonly paused: boolean;
}

/** Tile coordinates → canvas pixels (centre of the tile). */
function px(p: Point): { x: number; y: number } {
  return { x: (p.x + 0.5) * TILE, y: (p.y + MARGIN_TOP + 0.5) * TILE };
}

export function drawFrame(ctx: CanvasRenderingContext2D, game: PacmanGame, view: ViewOptions): void {
  const { width, height } = canvasSize(game.maze);
  ctx.fillStyle = "#05060d";
  ctx.fillRect(0, 0, width, height);
  drawMaze(ctx, game.maze);
  drawPellets(ctx, game, view.time);
  if (view.showTargets && game.state.phase === "playing") drawTargets(ctx, game);
  if (game.state.phase !== "gameOver") {
    if (game.state.phase !== "dying") for (const name of GHOST_NAMES) drawGhost(ctx, game, name, view.time);
    drawPac(ctx, game, view.time);
  }
  drawHud(ctx, game, view);
}

function drawMaze(ctx: CanvasRenderingContext2D, maze: Maze): void {
  ctx.strokeStyle = "#2f5bff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      const cell = cellAt(maze, { x, y });
      if (cell === "door") {
        ctx.fillStyle = "#ffa6d9";
        ctx.fillRect(x * TILE, (y + MARGIN_TOP) * TILE + TILE / 2 - 2, TILE, 4);
      }
      if (cell !== "wall") continue;
      // Outline only the wall edges that face something walkable.
      const left = x * TILE;
      const top = (y + MARGIN_TOP) * TILE;
      const open = (t: Tile): boolean => t.x >= 0 && t.x < maze.width && cellAt(maze, t) !== "wall";
      if (open({ x, y: y - 1 })) edge(ctx, left, top + 2, left + TILE, top + 2);
      if (open({ x, y: y + 1 })) edge(ctx, left, top + TILE - 2, left + TILE, top + TILE - 2);
      if (open({ x: x - 1, y })) edge(ctx, left + 2, top, left + 2, top + TILE);
      if (open({ x: x + 1, y })) edge(ctx, left + TILE - 2, top, left + TILE - 2, top + TILE);
    }
  }
  ctx.stroke();
}

function edge(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number): void {
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
}

function drawPellets(ctx: CanvasRenderingContext2D, game: PacmanGame, time: number): void {
  const { maze, state } = game;
  ctx.fillStyle = "#ffd9b3";
  state.pellets.forEach((pellet, i) => {
    if (pellet === "none") return;
    const c = px({ x: i % maze.width, y: Math.floor(i / maze.width) });
    if (pellet === "energizer" && Math.floor(time * 4) % 2 === 1) return; // blink
    ctx.beginPath();
    ctx.arc(c.x, c.y, pellet === "dot" ? 2 : 6, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawPac(ctx: CanvasRenderingContext2D, game: PacmanGame, time: number): void {
  const c = px(game.pacPosition());
  const { state } = game;
  const r = TILE * 0.7;
  let mouth = state.pac.motion.moving ? 0.25 * Math.abs(Math.sin(time * 14)) * Math.PI : 0.15 * Math.PI;
  if (state.phase === "dying") {
    // The mouth opens all the way as Pac-Man folds away.
    mouth = Math.PI * Math.min(1, 1 - state.phaseTimer / game.config.dyingSeconds);
  }
  const a = state.phase === "dying" ? -Math.PI / 2 : ANGLE[state.pac.motion.dir];
  ctx.fillStyle = "#ffe14d";
  ctx.beginPath();
  ctx.moveTo(c.x, c.y);
  ctx.arc(c.x, c.y, r, a + mouth, a + Math.PI * 2 - mouth);
  ctx.closePath();
  ctx.fill();
}

function drawGhost(ctx: CanvasRenderingContext2D, game: PacmanGame, name: GhostName, time: number): void {
  const ghost = game.state.ghosts[name];
  const pos = game.ghostPosition(name);
  // Waiting ghosts bob up and down in the house.
  const bob = ghost.state === "waiting" ? Math.sin(time * 6 + name.length) * 0.15 : 0;
  const c = px({ x: pos.x, y: pos.y + bob });
  const r = TILE * 0.7;
  const eyesOnly = ghost.state === "eyes" || ghost.state === "entering";

  if (!eyesOnly) {
    let body = COLORS[name];
    if (ghost.frightened) body = game.frightWarning && Math.floor(time * 8) % 2 === 0 ? "#f0f0ff" : "#2233cc";
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(c.x, c.y - r * 0.15, r, Math.PI, 0);
    const bottom = c.y + r * 0.85;
    ctx.lineTo(c.x + r, bottom);
    // Wavy skirt: three scallops that shift as the ghost moves.
    const phase = Math.floor(time * 8) % 2 === 0 ? 0 : r / 3;
    for (let i = 0; i < 3; i++) {
      const x0 = c.x + r - (i * 2 * r) / 3;
      ctx.lineTo(x0 - r / 3 + phase * 0.2, bottom - r * 0.3);
      ctx.lineTo(x0 - (2 * r) / 3, bottom);
    }
    ctx.closePath();
    ctx.fill();
  }

  if (ghost.frightened && !eyesOnly) {
    ctx.fillStyle = "#ffd9b3";
    ctx.fillRect(c.x - r * 0.4, c.y - r * 0.3, r * 0.2, r * 0.2);
    ctx.fillRect(c.x + r * 0.2, c.y - r * 0.3, r * 0.2, r * 0.2);
    return;
  }
  const look = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[ghost.motion.dir];
  for (const side of [-1, 1]) {
    const ex = c.x + side * r * 0.38;
    const ey = c.y - r * 0.25;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(ex, ey, r * 0.26, r * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#1d2a99";
    ctx.beginPath();
    ctx.arc(ex + look[0]! * r * 0.12, ey + look[1]! * r * 0.14, r * 0.13, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The teaching overlay: each ghost's target tile and how it was derived. */
function drawTargets(ctx: CanvasRenderingContext2D, game: PacmanGame): void {
  ctx.save();
  ctx.lineWidth = 1.5;
  for (const name of GHOST_NAMES) {
    const target = game.currentTarget(name);
    if (!target) continue;
    const color = COLORS[name];
    const from = px(game.ghostPosition(name));
    const t = px(target);
    ctx.strokeStyle = color;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(t.x, t.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeRect(t.x - TILE / 2 + 2, t.y - TILE / 2 + 2, TILE - 4, TILE - 4);

    if (name === "inky" && game.state.ghosts.inky.state === "roaming" && game.mode === "chase") {
      // Inky's vector: Blinky → pivot (2 ahead of Pac-Man), doubled.
      const pivot = px(inkyPivot(game.targetContext()));
      const blinky = px(occupiedTile(game.state.ghosts.blinky.motion, game.maze));
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.moveTo(blinky.x, blinky.y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillRect(pivot.x - 3, pivot.y - 3, 6, 6);
      ctx.globalAlpha = 1;
    }
    if (name === "clyde" && game.state.ghosts.clyde.state === "roaming" && game.mode === "chase") {
      // Clyde's 8-tile "shy" radius around himself.
      const c = px(game.ghostPosition("clyde"));
      ctx.globalAlpha = 0.25;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 8 * TILE, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
}

function drawHud(ctx: CanvasRenderingContext2D, game: PacmanGame, view: ViewOptions): void {
  const { state, maze } = game;
  const { width, height } = canvasSize(maze);
  ctx.fillStyle = "#e8ecf4";
  ctx.font = "bold 16px ui-monospace, monospace";
  ctx.textAlign = "left";
  ctx.fillText(`SCORE ${state.score}`, 8, 22);
  ctx.textAlign = "right";
  ctx.fillText(`LEVEL ${state.level}  LIVES ${state.lives}`, width - 8, 22);

  ctx.font = "13px ui-monospace, monospace";
  ctx.textAlign = "left";
  let mode: string;
  if (state.frightRemaining > 0) {
    mode = `FRIGHTENED ${state.frightRemaining.toFixed(1)}s`;
  } else {
    const left = phaseRemaining(state.schedule, game.spec.schedule);
    mode = `${game.mode.toUpperCase()} ${Number.isFinite(left) ? `${left.toFixed(1)}s` : "∞"}`;
  }
  const elroy = game.elroy > 0 ? `  ELROY ${game.elroy}` : "";
  ctx.fillStyle = "#9aa6c4";
  ctx.fillText(`mode ${mode}${elroy}`, 8, 44);
  ctx.textAlign = "right";
  ctx.fillText(`targets ${view.showTargets ? "on" : "off"} (T)`, width - 8, 44);

  ctx.textAlign = "center";
  ctx.font = "bold 18px ui-monospace, monospace";
  // The empty corridor under the house, where the arcade prints READY!
  const mid = (maze.houseExit.y + 6 + MARGIN_TOP + 0.5) * TILE;
  const banner =
    view.paused ? "PAUSED" :
    state.phase === "ready" ? "READY!" :
    state.phase === "levelClear" ? "LEVEL CLEAR" :
    state.phase === "gameOver" ? "GAME OVER — ENTER" : "";
  if (banner) {
    ctx.fillStyle = state.phase === "gameOver" ? "#ff4d4d" : "#ffe14d";
    ctx.fillText(banner, width / 2, mid + 6);
  }
  ctx.font = "12px ui-monospace, monospace";
  ctx.fillStyle = "#5d6684";
  ctx.fillText("arrows/WASD move · T targets · P pause", width / 2, height - 12);
}
