/**
 * Turns world state into draw commands. Positions are interpolated between the
 * previous and current step with `alpha`, using wrap-aware lerps so objects
 * crossing a screen edge snap instead of streaking across the playfield.
 */
import { lerpAngle, lerpWrapped, type DrawList } from "../engine";
import { SHIP_SPRITE, type Polygon } from "./assets";
import type { Body, World } from "./world";
import { particleFade } from "./world";

export const PALETTE = {
  background: "#05070c",
  rock: "#c9d4e8",
  bullet: "#ffd166",
  particle: "#ffb347",
  flame: "#ff7b54",
  hud: "#e8f1ff",
  dim: "#7f8aa3",
} as const;

export const LAYER = { background: 0, world: 10, effects: 20, hud: 30, overlay: 40 } as const;

interface View {
  readonly width: number;
  readonly height: number;
  readonly alpha: number;
}

function at(b: Body, v: View): { x: number; y: number } {
  return { x: lerpWrapped(b.px, b.x, v.alpha, v.width), y: lerpWrapped(b.py, b.y, v.alpha, v.height) };
}

export function renderWorld(world: World, shapes: readonly Polygon[], draw: DrawList, alpha: number, step: number): void {
  const view: View = { width: world.cfg.width, height: world.cfg.height, alpha };
  draw.layer(LAYER.background).clear(PALETTE.background);

  draw.layer(LAYER.world);
  for (const rock of world.rocks) {
    const shape = shapes[rock.shape % shapes.length];
    if (!shape) continue;
    const p = at(rock, view);
    draw.poly(shape, p.x, p.y, { color: PALETTE.rock, lineWidth: 2 }, {
      angle: lerpAngle(rock.pangle, rock.angle, alpha),
      scale: world.cfg.rocks.radius[rock.size],
    });
  }

  world.bullets.forEachActive((b) => {
    const p = at(b, view);
    draw.circle(p.x, p.y, 2.5, { color: PALETTE.bullet, fill: true });
  });

  const { ship } = world;
  // Blink while invulnerable: visible on alternate tenths of a second.
  const blinkHidden = ship.invulnerable > 0 && Math.floor(ship.invulnerable * 10) % 2 === 1;
  if (ship.alive && !blinkHidden) {
    const p = at(ship, view);
    const angle = lerpAngle(ship.pangle, ship.angle, alpha);
    if (ship.thrusting && step % 4 < 2) {
      draw.poly(
        [{ x: -7, y: -5 }, { x: -19, y: 0 }, { x: -7, y: 5 }],
        p.x,
        p.y,
        { color: PALETTE.flame, fill: true },
        { angle },
      );
    }
    draw.image(SHIP_SPRITE.key, p.x, p.y, { angle });
  }

  draw.layer(LAYER.effects);
  world.particles.forEachActive((particle) => {
    const p = at(particle, view);
    draw.rect(p.x - 1.5, p.y - 1.5, 3, 3, { color: PALETTE.particle, fill: true, alpha: particleFade(particle) });
  });
}

export function renderHud(world: World, best: number, draw: DrawList): void {
  const { width, height } = world.cfg;
  draw.layer(LAYER.hud);
  draw.text(String(world.score).padStart(6, "0"), 20, 34, { size: 24, color: PALETTE.hud });
  draw.text(`BEST ${String(Math.max(best, world.score)).padStart(6, "0")}`, width / 2, 30, { size: 14, color: PALETTE.dim, align: "center" });
  draw.text(`WAVE ${world.wave}`, width - 20, 30, { size: 14, color: PALETTE.dim, align: "right" });
  for (let i = 0; i < Math.min(world.lives, 8); i++) {
    draw.image(SHIP_SPRITE.key, 30 + i * 24, 58, { angle: -Math.PI / 2, scale: 0.6 });
  }
  if (world.phase === "waveClear") {
    draw.text(`WAVE ${world.wave + 1}`, width / 2, height / 2, { size: 28, color: PALETTE.hud, align: "center" });
  }
  if (!world.ship.alive && world.phase !== "gameOver" && world.ship.respawnTimer === 0) {
    draw.text("waiting for a clear space…", width / 2, height / 2 + 40, { size: 14, color: PALETTE.dim, align: "center" });
  }
}
