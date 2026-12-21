import { describe, expect, it } from "vitest";
import { distance, pointInPolygon, polygonEdges, rectanglePolygon, segment, vec } from "../src/core";
import { resolveCircle } from "../src/game/collision";
import { LevelError, parseLevel } from "../src/game/level";
import { PatrolPath } from "../src/game/patrol";
import { NO_INPUT, StealthGame, type GameInput } from "../src/game/stealthGame";
import vault from "../src/levels/vault.json";

const DT = 1 / 120;

/** An 800×400 room; override any field. */
function room(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name: "test room",
    width: 800,
    height: 400,
    playerStart: [300, 200],
    gemCount: 1,
    walls: [],
    spinners: [],
    guards: [],
    ...overrides,
  };
}

/**
 * A guard pacing on the spot, facing up or down, with a lantern wide enough
 * (inner half-angle 3 rad) to light everything except straight behind it.
 */
const lantern = {
  route: [[100, 200], [100, 201]],
  speed: 1,
  turnRate: 1,
  radius: 400,
  color: [1, 1, 1],
  intensity: 1.5,
  innerAngle: 3,
  outerAngle: Math.PI,
};

function run(game: StealthGame, seconds: number, input: GameInput = NO_INPUT): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) game.step(input, DT);
}

describe("parseLevel", () => {
  it("loads the shipped level", () => {
    const level = parseLevel(vault);
    expect(level.walls.length).toBeGreaterThan(5);
    expect(level.guards).toHaveLength(3);
  });

  it.each([
    [{ width: -1 }, "width"],
    [{ walls: [[[0, 0], [10, 0]]] }, "walls[0]"],
    [{ walls: [[[10, 10], [50, 10], [20, 20], [10, 50]]] }, "walls[0]"],
    [{ walls: [[[10, 10], [900, 10], [10, 50]]] }, "walls[0][1]"],
    [{ walls: [[[250, 150], [350, 150], [350, 250], [250, 250]]] }, "playerStart"],
    [{ guards: [{ ...lantern, route: [[5, 5]] }] }, "guards[0].route"],
    [{ guards: [{ ...lantern, innerAngle: 0.5, outerAngle: 0.4 }] }, "guards[0].outerAngle"],
    [{ guards: [{ ...lantern, color: [1, 1] }] }, "guards[0].color"],
    [{ gemCount: 1.5 }, "gemCount"],
    [{ spinners: [{ center: [10, 10], length: "long", thickness: 4, angularSpeed: 1 }] }, "spinners[0].length"],
  ])("rejects %j at %s", (patch, path) => {
    try {
      parseLevel(room(patch));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(LevelError);
      expect((e as LevelError).path).toBe(path);
    }
  });

  it("normalises wall winding", () => {
    const level = parseLevel(room({ walls: [[[500, 100], [500, 150], [550, 150], [550, 100]]] }));
    const w = level.walls[0]!;
    expect((w[1]!.x - w[0]!.x) * (w[2]!.y - w[0]!.y) - (w[2]!.x - w[0]!.x) * (w[1]!.y - w[0]!.y)).toBeGreaterThan(0);
  });
});

describe("PatrolPath", () => {
  it("walks a loop at constant speed and wraps around", () => {
    const path = new PatrolPath([vec(0, 0), vec(100, 0), vec(100, 100), vec(0, 100)]);
    expect(path.length).toBe(400);
    expect(path.sample(150).position).toEqual(vec(100, 50));
    expect(path.sample(150).heading).toBeCloseTo(Math.PI / 2);
    expect(path.sample(550).position).toEqual(path.sample(150).position);
    expect(path.sample(-50).position).toEqual(vec(0, 50));
  });

  it("turns two waypoints into a back-and-forth patrol", () => {
    const path = new PatrolPath([vec(0, 0), vec(10, 0)]);
    expect(path.sample(15).position).toEqual(vec(5, 0));
    expect(path.sample(15).heading).toBeCloseTo(Math.PI);
  });
});

describe("resolveCircle", () => {
  it("pushes a circle out of a wall along the shortest way", () => {
    const wall = segment(vec(0, 0), vec(100, 0));
    const out = resolveCircle(vec(50, 4), 10, [wall]);
    expect(out.x).toBeCloseTo(50);
    expect(out.y).toBeCloseTo(10);
  });

  it("settles into a corner held by two walls", () => {
    const walls = [segment(vec(0, 0), vec(100, 0)), segment(vec(0, 0), vec(0, 100))];
    const out = resolveCircle(vec(3, 3), 10, walls);
    expect(out.x).toBeGreaterThanOrEqual(10 - 1e-9);
    expect(out.y).toBeGreaterThanOrEqual(10 - 1e-9);
  });
});

describe("StealthGame", () => {
  it("is fully determined by its seed and inputs", () => {
    const level = parseLevel(vault);
    const a = new StealthGame(level, 42);
    const b = new StealthGame(level, 42);
    const inputs: GameInput[] = [
      { moveX: 1, moveY: 0, sneak: false },
      { moveX: 0.3, moveY: -1, sneak: true },
      { moveX: 1, moveY: -1, sneak: false },
    ];
    for (let i = 0; i < 1200; i++) {
      const input = inputs[Math.floor(i / 400)]!;
      expect(a.step(input, DT)).toEqual(b.step(input, DT));
    }
    expect(a.player).toEqual(b.player);
    expect(a.detection).toBe(b.detection);
    expect(a.guards.map((g) => g.position)).toEqual(b.guards.map((g) => g.position));
    expect(new StealthGame(level, 43).gems.map((g) => g.position)).not.toEqual(a.gems.map((g) => g.position));
  });

  it("places gems in open floor, away from walls, spinners and the start", () => {
    const level = parseLevel(vault);
    for (let seed = 0; seed < 20; seed++) {
      const game = new StealthGame(level, seed);
      expect(game.gems).toHaveLength(level.gemCount);
      for (const gem of game.gems) {
        expect(level.walls.some((w) => pointInPolygon(gem.position, w))).toBe(false);
        expect(distance(gem.position, level.playerStart)).toBeGreaterThan(220);
        for (const s of level.spinners) expect(distance(gem.position, s.center)).toBeGreaterThan(s.length / 2);
      }
    }
  });

  it("fails loudly when the gems cannot fit", () => {
    expect(() => new StealthGame(parseLevel(room({ gemCount: 200 })), 1)).toThrow(LevelError);
  });

  it("catches a player who stands in a guard's light", () => {
    const game = new StealthGame(parseLevel(room({ guards: [lantern] })), 1);
    game.step(NO_INPUT, DT);
    expect(game.exposure).toBeGreaterThan(0.3);
    const events: string[] = [];
    for (let i = 0; i < 600 && game.phase === "playing"; i++) events.push(...game.step(NO_INPUT, DT).map((e) => e.type));
    expect(game.phase).toBe("caught");
    expect(events).toContain("caught");
    const frozen = game.player;
    run(game, 0.5, { moveX: 1, moveY: 0, sneak: false });
    expect(game.player).toEqual(frozen);
  });

  it("never sees a player hidden behind a wall", () => {
    const wall = [[180, 100], [200, 100], [200, 300], [180, 300]];
    const game = new StealthGame(parseLevel(room({ guards: [lantern], walls: [wall] })), 1);
    run(game, 5);
    expect(game.exposure).toBe(0);
    expect(game.detection).toBe(0);
    expect(game.phase).toBe("playing");
  });

  it("detects a sneaking player more slowly", () => {
    const level = parseLevel(room({ guards: [lantern] }));
    const walking = new StealthGame(level, 1);
    const sneaking = new StealthGame(level, 1);
    run(walking, 0.2, NO_INPUT);
    run(sneaking, 0.2, { moveX: 0, moveY: 0, sneak: true });
    expect(sneaking.detection).toBeGreaterThan(0);
    expect(sneaking.detection).toBeLessThan(walking.detection);
  });

  it("lets suspicion fade once the player is back in the dark", () => {
    const wall = [[180, 100], [200, 100], [200, 300], [180, 300]];
    const game = new StealthGame(parseLevel(room({ guards: [lantern], walls: [wall], playerStart: [170, 330] })), 1);
    run(game, 0.3);
    const peak = game.detection;
    expect(peak).toBeGreaterThan(0);
    run(game, 0.6, { moveX: 1, moveY: 0, sneak: false }); // walk behind the wall's shadow
    run(game, 0.5);
    expect(game.exposure).toBe(0);
    expect(game.detection).toBeLessThan(peak);
  });

  it("collects gems and wins when the last one is taken", () => {
    const game = new StealthGame(parseLevel(room({ gemCount: 2 })), 7);
    const events: string[] = [];
    for (let i = 0; i < 120 * 20 && game.phase === "playing"; i++) {
      const target = game.gems.find((g) => !g.collected)!.position;
      const input = { moveX: target.x - game.player.x, moveY: target.y - game.player.y, sneak: false };
      events.push(...game.step(input, DT).map((e) => e.type));
    }
    expect(events).toEqual(["gem", "gem", "won"]);
    expect(game.phase).toBe("won");
  });

  it("keeps the player out of walls and spinners, even at a huge time step", () => {
    const level = parseLevel(vault);
    const game = new StealthGame(level, 3, { ...new StealthGame(level, 3).config, detectionRate: 0 });
    const dirs = [vec(1, 0), vec(0, -1), vec(-1, 0), vec(0, 1), vec(1, -1)];
    for (let i = 0; i < 3000; i++) {
      const d = dirs[Math.floor(i / 150) % dirs.length]!;
      game.step({ moveX: d.x, moveY: d.y, sneak: false }, i % 97 === 0 ? 0.25 : DT);
      for (const w of game.occluders) expect(pointInPolygon(game.player, w)).toBe(false);
      const { x, y } = game.player;
      expect(x > 0 && y > 0 && x < 1600 && y < 900).toBe(true);
    }
  });

  it("offers every light for rendering, with the lantern following the player", () => {
    const game = new StealthGame(parseLevel(vault), 5);
    const lights = game.lights();
    expect(lights).toHaveLength(3 + 1 + game.gemsLeft);
    expect(lights[3]!.position).toEqual(game.player);
    expect(game.lights(true)[3]!.radius).toBeLessThan(lights[3]!.radius);
  });

  it("casts moving shadows from spinners", () => {
    const level = parseLevel(room({ spinners: [{ center: [500, 200], length: 200, thickness: 10, angularSpeed: 1 }] }));
    const game = new StealthGame(level, 1);
    const before = game.occluders[0]!;
    run(game, 0.5);
    expect(game.occluders[0]).not.toEqual(before);
    expect(game.caster.segments.length).toBe(polygonEdges(rectanglePolygon(vec(0, 0), 1, 1)).length);
  });

  it("rejects a bad time step", () => {
    const game = new StealthGame(parseLevel(room()), 1);
    expect(() => game.step(NO_INPUT, -1)).toThrow(RangeError);
    expect(() => game.step(NO_INPUT, Number.NaN)).toThrow(RangeError);
  });
});
