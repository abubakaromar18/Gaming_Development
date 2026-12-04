import { describe, expect, it } from "vitest";
import { opposite, type Dir } from "../src/core/direction";
import { PacmanGame, POINTS, type GameEvent } from "../src/core/game";
import { isOpen } from "../src/core/maze";
import { createMotion } from "../src/core/motion";
import { mulberry32 } from "../src/core/rng";
import { GHOST_NAMES } from "../src/core/targeting";
import { NO_INPUT, placePac, playingGame, run, STEP, TINY_LAYOUT } from "./helpers";

const types = (events: GameEvent[]): string[] => events.map((e) => e.type);

describe("game flow", () => {
  it("waits in READY! before anything moves", () => {
    const game = new PacmanGame(mulberry32(1));
    const start = game.pacPosition();
    run(game, 1.9);
    expect(game.state.phase).toBe("ready");
    expect(game.pacPosition()).toEqual(start);
    run(game, 0.2);
    expect(game.state.phase).toBe("playing");
  });

  it("validates config and dt", () => {
    expect(() => new PacmanGame(mulberry32(1), { tilesPerSecond: 0 })).toThrow(/tilesPerSecond/);
    expect(() => new PacmanGame(mulberry32(1), { startLives: 0 })).toThrow(/startLives/);
    expect(() => playingGame().update(-1, NO_INPUT)).toThrow(RangeError);
  });

  it("splits a long frame into small substeps so nothing tunnels through Pac-Man", () => {
    const a = playingGame();
    const b = playingGame();
    a.update(0.1, NO_INPUT);
    for (let i = 0; i < 12; i++) b.update(0.1 / 12, NO_INPUT);
    expect(a.pacPosition().x).toBeCloseTo(b.pacPosition().x, 9);
  });
});

describe("Pac-Man", () => {
  it("eats dots for 10 points each", () => {
    const game = playingGame();
    const events = run(game, 0.5);
    const dots = events.filter((e) => e.type === "dotEaten").length;
    expect(dots).toBeGreaterThan(0);
    expect(game.state.score).toBe(dots * POINTS.dot);
    expect(game.state.pelletsLeft).toBe(253 - dots);
  });

  it("buffers a turn until the next junction that allows it", () => {
    const game = playingGame();
    // Heading left from the spawn (13,21), the first upward opening is (12,21).
    // It is a no-up tile, but that rule only binds ghosts.
    game.update(STEP, { turn: "up" });
    run(game, 1);
    expect(game.state.pac.motion.dir).toBe("up");
    expect(game.pacTile().x).toBe(12);
  });

  it("reverses instantly, mid-tile", () => {
    const game = playingGame();
    run(game, 0.15);
    const x = game.pacPosition().x;
    game.update(STEP, { turn: "right" });
    expect(game.state.pac.motion.dir).toBe("right");
    expect(Math.abs(game.pacPosition().x - x)).toBeLessThan(0.1);
  });

  it("never walks into walls or through the ghost-house door", () => {
    const game = playingGame();
    placePac(game, game.maze.houseExit, "down");
    run(game, 1, { turn: "down" });
    expect(game.pacTile()).toEqual(game.maze.houseExit);
    expect(game.state.pac.motion.moving).toBe(false);
  });
});

describe("energizers and fright", () => {
  function frightenedGame(): PacmanGame {
    const game = playingGame();
    placePac(game, { x: 1, y: 4 }, "up"); // energizer at (1,3)
    return game;
  }

  it("frighten and reverse every roaming ghost", () => {
    const game = frightenedGame();
    const blinkyDir = game.state.ghosts.blinky.motion.dir;
    const events = run(game, 0.15);
    expect(types(events)).toContain("energizerEaten");
    expect(game.state.frightRemaining).toBeGreaterThan(5.8);
    expect(game.state.ghosts.blinky.frightened).toBe(true);
    expect(game.state.ghosts.blinky.motion.dir).toBe(opposite(blinkyDir));
    expect(game.currentTarget("blinky")).toBeNull();
  });

  it("pauses the scatter/chase timer while ghosts are blue", () => {
    const game = frightenedGame();
    run(game, 0.15);
    const elapsed = game.state.schedule.elapsed;
    run(game, 3);
    expect(game.state.schedule.elapsed).toBe(elapsed);
  });

  it("score 200, 400, 800, 1600 for consecutive ghosts", () => {
    const game = frightenedGame();
    run(game, 0.15);
    const points: number[] = [];
    for (const name of GHOST_NAMES) {
      const g = game.state.ghosts[name];
      g.state = "roaming";
      g.frightened = true;
      g.motion = { ...game.state.pac.motion, tile: { ...game.state.pac.motion.tile } };
      for (const e of game.update(STEP, NO_INPUT)) if (e.type === "ghostEaten") points.push(e.points);
    }
    expect(points).toEqual([200, 400, 800, 1600]);
    for (const name of GHOST_NAMES) expect(game.state.ghosts[name].state).toBe("eyes");
  });

  it("send eaten ghosts home as eyes, where they revive", () => {
    const game = frightenedGame();
    run(game, 0.15);
    const blinky = game.state.ghosts.blinky;
    blinky.motion = { ...game.state.pac.motion, tile: { ...game.state.pac.motion.tile } };
    game.update(STEP, NO_INPUT);
    expect(blinky.state).toBe("eyes");
    expect(game.currentTarget("blinky")).toEqual(game.maze.houseExit);
    const seen = new Set<string>();
    for (let t = 0; t < 10 && !(seen.has("entering") && blinky.state === "roaming"); t += STEP) {
      game.update(STEP, NO_INPUT);
      seen.add(blinky.state);
      if (game.state.phase !== "playing") break;
    }
    expect([...seen]).toEqual(expect.arrayContaining(["eyes", "entering", "exiting", "roaming"]));
    expect(blinky.frightened).toBe(false);
  });

  it("end with every ghost back to normal", () => {
    const game = frightenedGame();
    placePac(game, { x: 1, y: 4 }, "up");
    const events = run(game, 6.2);
    expect(types(events)).toContain("frightEnded");
    for (const name of GHOST_NAMES) expect(game.state.ghosts[name].frightened).toBe(false);
  });
});

describe("ghost modes and personalities", () => {
  it("reverses roaming ghosts when scatter turns to chase", () => {
    const game = playingGame();
    run(game, 0.5);
    const dir = game.state.ghosts.blinky.motion.dir;
    game.state.schedule.elapsed = 7 - STEP / 2;
    const events = game.update(STEP, NO_INPUT);
    expect(events).toContainEqual({ type: "modeChanged", mode: "chase" });
    expect(game.state.ghosts.blinky.motion.dir).toBe(opposite(dir));
  });

  it("scatter sends Blinky to the top-right and Pinky to the top-left", () => {
    const game = playingGame();
    placePac(game, { x: 1, y: 27 }, "left"); // parked bottom-left, out of the way
    run(game, 6.5);
    const blinky = game.ghostPosition("blinky");
    const pinky = game.ghostPosition("pinky");
    expect(blinky.x).toBeGreaterThan(game.maze.width / 2);
    expect(blinky.y).toBeLessThan(9);
    expect(pinky.x).toBeLessThan(game.maze.width / 2);
    expect(pinky.y).toBeLessThan(9);
  });

  it("chase mode lets Blinky hunt down a parked Pac-Man", () => {
    const game = playingGame();
    placePac(game, { x: 1, y: 27 }, "left");
    game.state.schedule = { phase: 7, elapsed: 0 }; // permanent chase
    const events = run(game, 15);
    expect(types(events)).toContain("pacDied");
  });

  it("releases Pinky at once and Inky after 30 dots on level 1", () => {
    const game = playingGame();
    const first = game.update(STEP, NO_INPUT);
    expect(first).toContainEqual({ type: "ghostReleased", ghost: "pinky" });
    run(game, 2);
    expect(game.state.ghosts.pinky.state).toBe("roaming");
    expect(game.state.ghosts.inky.state).toBe("waiting");
    expect(game.currentTarget("pinky")).not.toBeNull();
  });

  it("enters Cruise Elroy when few dots remain, and Blinky then ignores scatter", () => {
    const game = playingGame();
    expect(game.elroy).toBe(0);
    game.state.pelletsLeft = 20;
    expect(game.elroy).toBe(1);
    game.state.pelletsLeft = 10;
    expect(game.elroy).toBe(2);
    expect(game.mode).toBe("scatter");
    expect(game.currentTarget("blinky")).toEqual(game.pacTile());
  });
});

describe("lives, levels and score", () => {
  function caughtGame(): PacmanGame {
    const game = playingGame();
    const blinky = game.state.ghosts.blinky;
    blinky.motion = createMotion(game.state.pac.motion.tile, "right");
    return game;
  }

  it("loses a life on contact with a normal ghost, then resets with the shared house counter", () => {
    const game = caughtGame();
    const events = game.update(STEP, NO_INPUT);
    expect(types(events)).toContain("pacDied");
    expect(game.state.lives).toBe(2);
    run(game, game.config.dyingSeconds + STEP);
    expect(game.state.phase).toBe("ready");
    expect(game.pacTile()).toEqual(game.maze.pacSpawn);
    expect(game.state.house.global).toBe(0);
    expect(game.state.elroySuspended).toBe(true);
  });

  it("ends the game when the last life is lost", () => {
    const game = caughtGame();
    game.state.lives = 1;
    game.update(STEP, NO_INPUT);
    const events = run(game, game.config.dyingSeconds + STEP);
    expect(types(events)).toContain("gameOver");
    expect(game.state.phase).toBe("gameOver");
    expect(run(game, 1)).toEqual([]);
  });

  it("clears the level when the last pellet is eaten and restocks the maze", () => {
    const game = playingGame({ layout: TINY_LAYOUT });
    game.state.pellets = game.state.pellets.map(() => "none");
    const target = { x: 4, y: 7 };
    game.state.pellets[target.y * game.maze.width + target.x] = "dot";
    game.state.pelletsLeft = 1;
    const events = run(game, 0.3);
    expect(events).toContainEqual({ type: "levelCleared", level: 1 });
    run(game, game.config.levelClearSeconds + STEP);
    expect(game.state.level).toBe(2);
    expect(game.state.pelletsLeft).toBe(game.maze.pellets.filter((p) => p !== "none").length);
  });

  it("awards one extra life at 10,000 points", () => {
    const game = playingGame();
    game.state.score = 9_995;
    const events = run(game, 0.5);
    expect(types(events).filter((t) => t === "extraLife")).toHaveLength(1);
    expect(game.state.lives).toBe(4);
  });
});

/** A simple pseudo-random driver so long runs exercise every system. */
function autopilot(seed: number): (t: number) => Dir | null {
  const rng = mulberry32(seed);
  const dirs: Dir[] = ["up", "left", "down", "right"];
  return (step) => (step % 30 === 0 ? dirs[Math.floor(rng() * 4)]! : null);
}

describe("determinism and invariants", () => {
  it("replays identically from the same seed and inputs", () => {
    const play = (): string => {
      const game = new PacmanGame(mulberry32(99));
      const drive = autopilot(5);
      for (let i = 0; i < 120 * 60; i++) game.update(STEP, { turn: drive(i) });
      return JSON.stringify(game.state);
    };
    expect(play()).toEqual(play());
  });

  it("soak: 10 simulated minutes keep every actor on open tiles and ghosts never reverse on their own", () => {
    let game = new PacmanGame(mulberry32(2024));
    const drive = autopilot(11);
    let lastScore = 0;
    let reversalsChecked = 0;
    for (let i = 0; i < 120 * 600; i++) {
      const before = GHOST_NAMES.map((n) => ({ ...game.state.ghosts[n], dir: game.state.ghosts[n].motion.dir }));
      const phaseBefore = game.state.phase;
      const events = game.update(STEP, { turn: drive(i) });
      const s = game.state;

      expect(isOpen(game.maze, s.pac.motion.tile)).toBe(true);
      expect(s.score).toBeGreaterThanOrEqual(lastScore);
      expect(s.pelletsLeft).toBe(s.pellets.filter((p) => p !== "none").length);
      lastScore = s.score;

      const forced = events.some((e) => e.type === "modeChanged" || e.type === "energizerEaten" || e.type === "pacDied");
      GHOST_NAMES.forEach((name, k) => {
        const g = s.ghosts[name];
        if (g.state === "roaming" || g.state === "eyes") expect(isOpen(game.maze, g.motion.tile)).toBe(true);
        const prev = before[k]!;
        if (!forced && phaseBefore === "playing" && prev.state === g.state && (g.state === "roaming" || g.state === "eyes")) {
          reversalsChecked++;
          expect(g.motion.dir, `${name} reversed at step ${i}`).not.toBe(opposite(prev.dir));
        }
      });

      if (s.phase === "gameOver") {
        game = new PacmanGame(mulberry32(i));
        lastScore = 0;
      }
    }
    expect(reversalsChecked).toBeGreaterThan(100_000);
  });
});
