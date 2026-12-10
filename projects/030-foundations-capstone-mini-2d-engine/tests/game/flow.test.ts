/**
 * End-to-end tests through the real composition root: engine + loaders +
 * scenes + events, driven headlessly with scripted key presses and frame times.
 */
import { describe, expect, it } from "vitest";
import { LoadingScene, type DrawCommand, type Loader } from "../../src/engine";
import { createGame, type Game } from "../../src/game/createGame";
import { MemoryHighScoreStore } from "../../src/game/highScores";
import { GAME_OVER_DELAY, PlayScene } from "../../src/game/scenes/playScene";
import { snapshot } from "./helpers";

const fakeSprite: Loader = async (h) => ({ key: h.key });
const STEP = 1 / 60;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function newGame(seed = 1234, platformLoaders: Record<string, Loader> = { sprite: fakeSprite }, highScores = new MemoryHighScoreStore()) {
  return { game: createGame({ seed, highScores, platformLoaders }), highScores };
}

function tap(game: Game, code: string): void {
  game.input.keyDown(code);
  game.frame(STEP);
  game.input.keyUp(code);
  game.frame(STEP);
}

async function toTitle(game: Game): Promise<void> {
  game.frame(STEP);
  await settle();
  game.frame(STEP);
  expect(game.scenes.names()).toEqual(["title"]);
}

function playScene(game: Game): PlayScene {
  const scene = game.scenes.find("play");
  if (!(scene instanceof PlayScene)) throw new Error("no play scene");
  return scene;
}

const texts = (cmds: readonly DrawCommand[]) => cmds.flatMap((c) => (c.kind === "text" ? [c.text] : []));

describe("game flow", () => {
  it("loads assets, then shows the title screen", async () => {
    const { game } = newGame();
    expect(game.scenes.names()).toEqual(["loading"]);
    await toTitle(game);
    expect(texts(game.render().commands())).toContain("ROCK BREAKER");
  });

  it("stays on the loading screen and lists failures when an asset cannot load", async () => {
    const { game } = newGame(1, {
      sprite: async () => {
        throw new Error("GPU on fire");
      },
    });
    game.frame(STEP);
    await settle();
    game.frame(STEP);
    expect(game.scenes.names()).toEqual(["loading"]);
    const loading = game.scenes.top;
    if (!(loading instanceof LoadingScene)) throw new Error("expected the loading scene");
    expect(loading.failures.map((f) => f.key)).toEqual(["sprite.ship"]);
    expect(texts(game.render().commands()).some((t) => t.includes("GPU on fire"))).toBe(true);
  });

  it("starts a game, pauses without advancing the world, and resumes", async () => {
    const { game } = newGame();
    await toTitle(game);
    tap(game, "Enter");
    expect(game.scenes.names()).toEqual(["play"]);
    const world = playScene(game).world;

    tap(game, "KeyP");
    expect(game.scenes.names()).toEqual(["play", "pause"]);
    const frozen = snapshot(world);
    for (let i = 0; i < 120; i++) game.frame(STEP);
    expect(snapshot(world)).toBe(frozen);

    // The overlay renders on top of the still-visible game.
    const rendered = texts(game.render().commands());
    expect(rendered).toContain("PAUSED");
    expect(rendered.some((t) => t.startsWith("WAVE"))).toBe(true);

    tap(game, "KeyP");
    expect(game.scenes.names()).toEqual(["play"]);
    for (let i = 0; i < 10; i++) game.frame(STEP);
    expect(snapshot(world)).not.toBe(frozen);
  });

  it("toggles pause once even when one render frame runs several steps", async () => {
    const { game } = newGame();
    await toTitle(game);
    tap(game, "Enter");
    game.input.keyDown("KeyP");
    game.frame(STEP * 4); // four fixed steps, one key press
    expect(game.scenes.names()).toEqual(["play", "pause"]);
  });

  it("quits from pause back to the title", async () => {
    const { game } = newGame();
    await toTitle(game);
    tap(game, "Enter");
    tap(game, "Escape");
    tap(game, "KeyQ");
    expect(game.scenes.names()).toEqual(["title"]);
  });

  it("goes to game over after the last life, records the best score, and returns to title", async () => {
    const { game, highScores } = newGame();
    await toTitle(game);
    tap(game, "Enter");
    const world = playScene(game).world;
    world.score = 4321;
    world.lives = 1;
    world.ship.invulnerable = 0;
    const rock = world.rocks[0]!;
    rock.x = world.ship.x;
    rock.y = world.ship.y;
    rock.vx = rock.vy = 0;

    game.frame(STEP);
    expect(world.phase).toBe("gameOver");
    expect(game.scenes.names()).toEqual(["play"]); // explosion plays out first
    for (let t = 0; t < GAME_OVER_DELAY + 0.1; t += STEP) game.frame(STEP);
    expect(game.scenes.names()).toEqual(["gameOver"]);
    expect(highScores.load()).toBe(4321);
    expect(texts(game.render().commands())).toContain("NEW BEST!");

    tap(game, "Enter"); // ignored during the input grace period
    expect(game.scenes.names()).toEqual(["gameOver"]);
    for (let i = 0; i < 60; i++) game.frame(STEP);
    tap(game, "Enter");
    expect(game.scenes.names()).toEqual(["title"]);
  });

  it("unsubscribes the play scene's listeners when it exits", async () => {
    const { game } = newGame();
    await toTitle(game);
    const baseline = game.events.listenerCount("gameOver");
    tap(game, "Enter");
    expect(game.events.listenerCount("gameOver")).toBe(baseline + 1);
    tap(game, "KeyP");
    tap(game, "KeyQ");
    expect(game.events.listenerCount("gameOver")).toBe(baseline);
  });
});

describe("determinism", () => {
  /**
   * Plays a scripted session. Key changes are injected by a before-step hook,
   * so they land on exact simulation steps however frame time is sliced.
   */
  async function playScripted(seed: number, frameTime: () => number): Promise<string> {
    const { game } = newGame(seed);
    await toTitle(game);
    tap(game, "Enter");
    const world = playScene(game).world;
    const start = game.ctx.time.step;
    const script = new Map<number, Array<["down" | "up", string]>>([
      [0, [["down", "Space"]]],
      [30, [["down", "ArrowLeft"]]],
      [90, [["up", "ArrowLeft"], ["down", "ArrowUp"]]],
      [160, [["up", "ArrowUp"]]],
      [200, [["down", "ArrowRight"]]],
      [203, [["up", "ArrowRight"]]],
      [400, [["down", "ArrowRight"]]],
      [600, [["up", "ArrowRight"], ["up", "Space"]]],
    ]);
    game.onBeforeStep((step) => {
      for (const [kind, code] of script.get(step - start) ?? []) {
        if (kind === "down") game.input.keyDown(code);
        else game.input.keyUp(code);
      }
    });
    while (game.ctx.time.step - start < 900) game.frame(frameTime());
    // Frames may overshoot by a few steps; compare at a common step count.
    return `${game.ctx.time.step - start}|${snapshot(world)}`;
  }

  it("reproduces the same game from the same seed and inputs", async () => {
    const a = await playScripted(99, () => STEP);
    const b = await playScripted(99, () => STEP);
    expect(a).toBe(b);
    const c = await playScripted(100, () => STEP);
    expect(c).not.toBe(a);
  });

  it("produces the same simulation at 60 fps and at a jittery 30 fps", async () => {
    const smooth = await playScripted(7, () => STEP);
    let i = 0;
    // 2+3+1+3 = 9 steps per cycle and 900 is divisible by 9, so both runs stop at step 900.
    const jitter = [STEP * 2, STEP * 3, STEP, STEP * 3];
    const choppy = await playScripted(7, () => jitter[i++ % jitter.length]!);
    expect(choppy).toBe(smooth);
  });
});
