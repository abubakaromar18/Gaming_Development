import { PacmanGame, type GameConfig, type GameEvent, type PacInput } from "../src/core/game";
import { DIRS, offset, type Dir, type Tile } from "../src/core/direction";
import { isOpen, type Maze } from "../src/core/maze";
import { createMotion } from "../src/core/motion";
import { mulberry32 } from "../src/core/rng";

/** A small ring around a ghost house: easy to reason about in tests. */
export const TINY_LAYOUT: readonly string[] = [
  "###########",
  "#o...G...o#",
  "#.###-###.#",
  "#.#HHHHH#.#",
  "#.#HHHHH#.#",
  "#.#HHHHH#.#",
  "#.#######.#",
  "#....P....#",
  "###########",
];

export const STEP = 1 / 120;
export const NO_INPUT: PacInput = { turn: null };

/** A game already past the READY! pause. */
export function playingGame(config: Partial<GameConfig> = {}, seed = 1): PacmanGame {
  const game = new PacmanGame(mulberry32(seed), config);
  game.state.phase = "playing";
  game.state.phaseTimer = 0;
  return game;
}

/** Park Pac-Man on a tile, facing a direction, not moving. */
export function placePac(game: PacmanGame, tile: Tile, dir: Dir): void {
  game.state.pac.motion = createMotion(tile, dir);
  game.state.pac.desired = dir;
}

/** Run fixed steps and collect every event. */
export function run(game: PacmanGame, seconds: number, input: PacInput = NO_INPUT): GameEvent[] {
  const events: GameEvent[] = [];
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i++) events.push(...game.update(STEP, input));
  return events;
}

export function openNeighbours(maze: Maze, tile: Tile): Dir[] {
  return DIRS.filter((d) => isOpen(maze, offset(tile, d)));
}
