import type { EventSink } from "../../src/engine";
import { DEFAULT_CONFIG, type GameConfig } from "../../src/game/config";
import type { GameEvents } from "../../src/game/types";
import type { Rock, World } from "../../src/game/world";

export const DT = 1 / 60;

export class RecordingSink implements EventSink<GameEvents> {
  readonly events: Array<{ type: keyof GameEvents; payload: unknown }> = [];
  enqueue<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    this.events.push({ type, payload });
  }
  of<K extends keyof GameEvents>(type: K): GameEvents[K][] {
    return this.events.filter((e) => e.type === type).map((e) => e.payload as GameEvents[K]);
  }
}

export function testConfig(overrides: Partial<GameConfig> = {}): GameConfig {
  return { ...DEFAULT_CONFIG, ...overrides };
}

/** Put a single stationary rock at a position, replacing the wave. */
export function placeRock(world: World, size: 1 | 2 | 3, x: number, y: number): Rock {
  const rock: Rock = { id: world.nextRockId++, size, shape: 0, spin: 0, x, y, px: x, py: y, vx: 0, vy: 0, angle: 0, pangle: 0 };
  world.rocks.push(rock);
  return rock;
}

/** Deterministic, comparable summary of a world. */
export function snapshot(world: World): string {
  const r = (n: number) => n.toFixed(6);
  const bullets: string[] = [];
  world.bullets.forEachActive((b) => bullets.push(`${r(b.x)},${r(b.y)},${r(b.life)}`));
  return JSON.stringify({
    ship: [world.ship.alive, r(world.ship.x), r(world.ship.y), r(world.ship.angle)],
    rocks: world.rocks.map((k) => `${k.id}:${k.size}:${r(k.x)},${r(k.y)}`),
    bullets,
    score: world.score,
    lives: world.lives,
    wave: world.wave,
    phase: world.phase,
  });
}
