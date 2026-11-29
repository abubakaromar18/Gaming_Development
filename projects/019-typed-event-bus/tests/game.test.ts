import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, validateConfig } from "../src/core/config";
import { CometGame } from "../src/core/game";
import { mulberry32 } from "../src/core/rng";
import { QUIET, recordingBus } from "./helpers";

const still = { move: 0 };

function setup(config = QUIET) {
  const rec = recordingBus();
  const game = new CometGame(config, rec.bus);
  game.start(mulberry32(1));
  rec.bus.flush();
  return { ...rec, game, run: (seconds: number, input = still) => { game.update(seconds, input); rec.bus.flush(); } };
}

describe("CometGame", () => {
  it("announces the start and does nothing before start()", () => {
    const rec = recordingBus();
    const game = new CometGame(QUIET, rec.bus);
    game.update(1, still);
    expect(game.view.phase).toBe("idle");
    game.start(mulberry32(1));
    expect(rec.events).toHaveLength(0); // queued, not delivered
    rec.bus.flush();
    expect(rec.events).toEqual([{ type: "gameStarted", payload: { lives: 3 } }]);
  });

  it("emits starCaught when a star lands in the basket and removes it", () => {
    const { game, events, run } = setup();
    game.spawn("golden", game.view.basketX, 560);
    run(0.5);
    expect(events.at(-1)).toMatchObject({ type: "starCaught", payload: { kind: "golden" } });
    expect(game.view.objects).toHaveLength(0);
  });

  it("emits starMissed when a star falls past the bottom, but not for rocks", () => {
    const { game, types, run } = setup();
    game.spawn("star", 20, 600);
    game.spawn("rock", 30, 600);
    run(1);
    expect(types()).toEqual(["gameStarted", "starMissed"]);
    expect(game.view.objects).toHaveLength(0);
  });

  it("a rock hit costs a life and grants invulnerability", () => {
    const { game, events, run } = setup();
    game.spawn("rock", game.view.basketX, 560);
    game.spawn("rock", game.view.basketX, 540);
    run(0.6);
    const hits = events.filter((e) => e.type === "rockHit");
    expect(hits).toEqual([{ type: "rockHit", payload: expect.objectContaining({ livesLeft: 2 }) }]);
    expect(game.view.lives).toBe(2);
    expect(game.view.invulnerable).toBeGreaterThan(0);
  });

  it("ends the game on the last life: gameOver is emitted once and the simulation freezes", () => {
    const { game, types, run } = setup();
    for (let i = 0; i < 3; i++) {
      game.spawn("rock", game.view.basketX, 560);
      game.spawn("star", 20, 630); // misses in the same step window as the last hit
      run(1.5);
    }
    expect(game.view.phase).toBe("over");
    expect(types().filter((t) => t === "gameOver")).toHaveLength(1);
    expect(types().at(-1)).toBe("gameOver");
    const snapshot = JSON.stringify(game.view);
    run(5, { move: 1 });
    expect(JSON.stringify(game.view)).toBe(snapshot);
  });

  it("moves and clamps the basket", () => {
    const { game, run } = setup();
    run(0.1, { move: 1 });
    expect(game.view.basketX).toBeCloseTo(240 + 44, 5);
    run(10, { move: -5 });
    expect(game.view.basketX).toBe(QUIET.basketWidth / 2);
    run(0.1, { move: Number.NaN });
    expect(game.view.basketX).toBe(QUIET.basketWidth / 2);
  });

  it("advances waves on a timer and makes later spawns fall faster", () => {
    const { game, events, run } = setup();
    const early = game.spawn("star", 20, -100).vy;
    run(QUIET.waveSeconds * 2 + 0.01);
    expect(events.filter((e) => e.type === "waveAdvanced").map((e) => e.payload)).toEqual([{ wave: 2 }, { wave: 3 }]);
    expect(game.spawn("star", 20).vy).toBeGreaterThan(early);
  });

  it("pauses and resumes, freezing time while paused", () => {
    const { game, types, run } = setup();
    game.setPaused(true);
    game.setPaused(true);
    run(3);
    expect(game.view.elapsed).toBe(0);
    game.setPaused(false);
    run(0.5);
    expect(game.view.elapsed).toBeCloseTo(0.5);
    expect(types()).toEqual(["gameStarted", "paused", "resumed"]);
  });

  it("is deterministic: same seed and inputs give the same event stream", () => {
    const play = (seed: number) => {
      const rec = recordingBus();
      const game = new CometGame(DEFAULT_CONFIG, rec.bus);
      game.start(mulberry32(seed));
      for (let i = 0; i < 60 * 30; i++) {
        game.update(1 / 60, { move: Math.sin(i / 40) });
        rec.bus.flush();
      }
      return JSON.stringify(rec.events);
    };
    expect(play(7)).toBe(play(7));
    expect(play(7)).not.toBe(play(8));
  });

  it("sub-steps large dt so a fast object cannot tunnel through the basket", () => {
    const { game, types, run } = setup();
    game.spawn("star", game.view.basketX, 500);
    run(1); // one huge frame: the star would jump from y=500 to y=670 without sub-steps
    expect(types()).toContain("starCaught");
  });

  it("rejects invalid dt and invalid configs", () => {
    const { game } = setup();
    expect(() => game.update(-1, still)).toThrow(RangeError);
    expect(() => game.update(Number.NaN, still)).toThrow(RangeError);
    expect(() => validateConfig({ ...DEFAULT_CONFIG, lives: 0 })).toThrow(/lives/);
    expect(() => validateConfig({ ...DEFAULT_CONFIG, basketWidth: 9999 })).toThrow(/basketWidth/);
    expect(() => validateConfig({ ...DEFAULT_CONFIG, goldenChance: 2 })).toThrow(/goldenChance/);
    expect(() => validateConfig({ ...DEFAULT_CONFIG, maxStep: 0 })).toThrow(/maxStep/);
  });
});
