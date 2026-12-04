/**
 * The game rules: Pac-Man, dots, energizers, ghost modes, the house, lives
 * and levels. Everything here is deterministic given (seed, inputs, dt).
 *
 * All mutable data lives in `state`, a plain JSON-serializable object, so a
 * snapshot is just JSON.stringify(game.state). PacmanGame owns the rules
 * that change it; the maze and config never change after construction.
 */
import { offset, opposite, sameTile, type Dir, type Tile } from "./direction";
import { ghostPosition, ghostSpeed, homeSlot, exitPath, pathLength, type Ghost } from "./ghost";
import {
  createHouse,
  HOUSE_ORDER,
  nextRelease,
  recordDot,
  tickIdle,
  useGlobalCounter,
  type HouseGhost,
  type HouseState,
} from "./house";
import { DEFAULT_LAYOUT } from "./layout";
import { levelSpec, type LevelSpec } from "./levels";
import { countPellets, indexOf, isOpen, isTunnel, parseMaze, type Maze, type Pellet } from "./maze";
import { advance, createMotion, occupiedTile, positionOf, reverse, wrappedDistance, type Motion, type Point } from "./motion";
import { steerToward, wander } from "./navigation";
import type { Rng } from "./rng";
import { advanceSchedule, createSchedule, scheduleMode, type GhostMode, type ScheduleState } from "./schedule";
import { GHOST_NAMES, ghostTarget, type GhostName, type TargetContext } from "./targeting";

export interface GameConfig {
  readonly layout: readonly string[];
  /** 100% speed in tiles per second (the arcade's is about 9.47). */
  readonly tilesPerSecond: number;
  /** Speed of eaten ghosts' eyes, as a fraction of 100%. */
  readonly eyesSpeed: number;
  /** Speed while gliding in and out of the house, in tiles per second. */
  readonly houseTilesPerSecond: number;
  readonly readySeconds: number;
  readonly dyingSeconds: number;
  readonly levelClearSeconds: number;
  readonly startLives: number;
  readonly startLevel: number;
  readonly extraLifeScore: number;
  /** Pac-Man and a ghost touch when their centres are closer than this (tiles). */
  readonly catchDistance: number;
  /** Larger dt values are split into substeps no longer than this. */
  readonly maxStepSeconds: number;
  readonly overflowBug: boolean;
}

export const DEFAULT_CONFIG: GameConfig = {
  layout: DEFAULT_LAYOUT,
  tilesPerSecond: 9.47,
  eyesSpeed: 1.6,
  houseTilesPerSecond: 4,
  readySeconds: 2,
  dyingSeconds: 1.5,
  levelClearSeconds: 2,
  startLives: 3,
  startLevel: 1,
  extraLifeScore: 10_000,
  catchDistance: 0.6,
  maxStepSeconds: 1 / 120,
  overflowBug: true,
};

export const POINTS = { dot: 10, energizer: 50, firstGhost: 200 } as const;

export type Phase = "ready" | "playing" | "dying" | "levelClear" | "gameOver";

export type GameEvent =
  | { readonly type: "dotEaten" }
  | { readonly type: "energizerEaten" }
  | { readonly type: "ghostEaten"; readonly ghost: GhostName; readonly points: number }
  | { readonly type: "ghostReleased"; readonly ghost: GhostName }
  | { readonly type: "modeChanged"; readonly mode: GhostMode }
  | { readonly type: "frightEnded" }
  | { readonly type: "pacDied" }
  | { readonly type: "extraLife" }
  | { readonly type: "levelCleared"; readonly level: number }
  | { readonly type: "gameOver" };

/** Player intent: the direction last pressed, or null for "no new input". */
export interface PacInput {
  readonly turn: Dir | null;
}

export interface PacState {
  motion: Motion;
  /** Buffered turn: taken at the first tile centre where it is possible. */
  desired: Dir;
}

export interface GameState {
  phase: Phase;
  phaseTimer: number;
  level: number;
  score: number;
  lives: number;
  extraLifeAwarded: boolean;
  pellets: Pellet[];
  pelletsLeft: number;
  pac: PacState;
  ghosts: Record<GhostName, Ghost>;
  schedule: ScheduleState;
  house: HouseState;
  frightRemaining: number;
  ghostsEatenThisFright: number;
  /** Cruise Elroy pauses after a death until Clyde is out of the house. */
  elroySuspended: boolean;
}

export class PacmanGame {
  readonly maze: Maze;
  readonly config: GameConfig;
  readonly state: GameState;
  private readonly rng: Rng;
  private events: GameEvent[] = [];

  constructor(rng: Rng, config: Partial<GameConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    validateConfig(this.config);
    this.maze = parseMaze(this.config.layout);
    this.rng = rng;
    this.state = {
      phase: "ready",
      phaseTimer: this.config.readySeconds,
      level: this.config.startLevel,
      score: 0,
      lives: this.config.startLives,
      extraLifeAwarded: false,
      pellets: [...this.maze.pellets],
      pelletsLeft: countPellets(this.maze.pellets),
      pac: { motion: createMotion(this.maze.pacSpawn, "left"), desired: "left" },
      ghosts: this.freshGhosts(),
      schedule: createSchedule(),
      house: createHouse(),
      frightRemaining: 0,
      ghostsEatenThisFright: 0,
      elroySuspended: false,
    };
  }

  get spec(): LevelSpec {
    return levelSpec(this.state.level);
  }

  get mode(): GhostMode {
    return scheduleMode(this.state.schedule);
  }

  /** True during the last stretch of fright time, when ghosts flash white. */
  get frightWarning(): boolean {
    const r = this.state.frightRemaining;
    return r > 0 && r <= this.spec.frightWarningSeconds;
  }

  get elroy(): 0 | 1 | 2 {
    if (this.state.elroySuspended) return 0;
    const left = this.state.pelletsLeft;
    if (left <= this.spec.elroy2Dots) return 2;
    if (left <= this.spec.elroy1Dots) return 1;
    return 0;
  }

  pacPosition(): Point {
    return positionOf(this.state.pac.motion);
  }

  pacTile(): Tile {
    return occupiedTile(this.state.pac.motion, this.maze);
  }

  ghostPosition(name: GhostName): Point {
    return ghostPosition(this.state.ghosts[name], this.maze);
  }

  targetContext(): TargetContext {
    return {
      pac: this.pacTile(),
      pacDir: this.state.pac.motion.dir,
      blinky: occupiedTile(this.state.ghosts.blinky.motion, this.maze),
      overflowBug: this.config.overflowBug,
    };
  }

  /**
   * The tile a ghost is steering toward right now, or null if it has none
   * (waiting in the house, gliding through the door, or frightened).
   */
  currentTarget(name: GhostName): Tile | null {
    const ghost = this.state.ghosts[name];
    if (ghost.state === "eyes") return this.maze.houseExit;
    if (ghost.state !== "roaming" || ghost.frightened) return null;
    const self = occupiedTile(ghost.motion, this.maze);
    return ghostTarget(name, self, this.mode, this.targetContext(), this.maze, this.elroy > 0);
  }

  /** Advance the game by `dt` seconds. Returns what happened, in order. */
  update(dt: number, input: PacInput): GameEvent[] {
    if (!(dt >= 0) || !Number.isFinite(dt)) throw new RangeError(`dt must be a finite number >= 0, got ${dt}`);
    this.events = [];
    if (input.turn) this.state.pac.desired = input.turn;
    const substeps = Math.max(1, Math.ceil(dt / this.config.maxStepSeconds - 1e-9));
    for (let i = 0; i < substeps; i++) this.step(dt / substeps);
    return this.events;
  }

  private step(dt: number): void {
    const s = this.state;
    switch (s.phase) {
      case "ready":
        s.phaseTimer -= dt;
        if (s.phaseTimer <= 0) s.phase = "playing";
        return;
      case "dying":
        s.phaseTimer -= dt;
        if (s.phaseTimer > 0) return;
        if (s.lives <= 0) {
          s.phase = "gameOver";
          this.emit({ type: "gameOver" });
        } else {
          this.resetActors();
          useGlobalCounter(s.house);
          s.elroySuspended = true;
          this.enter("ready", this.config.readySeconds);
        }
        return;
      case "levelClear":
        s.phaseTimer -= dt;
        if (s.phaseTimer <= 0) this.startLevel(s.level + 1);
        return;
      case "gameOver":
        return;
      case "playing":
        this.stepPlaying(dt);
        return;
    }
  }

  private stepPlaying(dt: number): void {
    const s = this.state;
    this.movePac(dt);
    this.eatAt(this.pacTile());
    if (s.pelletsLeft === 0) {
      this.emit({ type: "levelCleared", level: s.level });
      this.enter("levelClear", this.config.levelClearSeconds);
      return;
    }
    this.tickModes(dt);
    this.releaseFromHouse(dt);
    for (const name of GHOST_NAMES) this.moveGhost(s.ghosts[name], dt);
    this.resolveCollisions();
  }

  private movePac(dt: number): void {
    const pac = this.state.pac;
    // Pac-Man may reverse mid-corridor at any time; other turns wait for a centre.
    if (pac.motion.moving && pac.desired === opposite(pac.motion.dir)) {
      reverse(pac.motion, this.maze);
    }
    const speed = this.state.frightRemaining > 0 ? this.spec.pacFrightSpeed : this.spec.pacSpeed;
    advance(pac.motion, speed * this.config.tilesPerSecond * dt, this.maze, (m) => {
      if (isOpen(this.maze, offset(m.tile, pac.desired))) return pac.desired;
      return isOpen(this.maze, offset(m.tile, m.dir)) ? m.dir : null;
    });
  }

  private eatAt(tile: Tile): void {
    const s = this.state;
    const i = indexOf(this.maze, tile);
    const pellet = s.pellets[i];
    if (pellet === undefined || pellet === "none") return;
    s.pellets[i] = "none";
    s.pelletsLeft -= 1;
    recordDot(s.house, this.waitingGhosts());
    if (pellet === "dot") {
      this.addScore(POINTS.dot);
      this.emit({ type: "dotEaten" });
    } else {
      this.addScore(POINTS.energizer);
      this.emit({ type: "energizerEaten" });
      this.startFright();
    }
  }

  private startFright(): void {
    const s = this.state;
    s.ghostsEatenThisFright = 0;
    for (const name of GHOST_NAMES) {
      const g = s.ghosts[name];
      if (g.state === "roaming") reverse(g.motion, this.maze);
    }
    // On late levels fright lasts 0 s: the ghosts reverse but never turn blue.
    if (this.spec.frightSeconds <= 0) return;
    s.frightRemaining = this.spec.frightSeconds;
    for (const name of GHOST_NAMES) {
      const g = s.ghosts[name];
      if (g.state !== "eyes" && g.state !== "entering") g.frightened = true;
    }
  }

  /** Fright pauses the scatter/chase timer; it resumes where it left off. */
  private tickModes(dt: number): void {
    const s = this.state;
    if (s.frightRemaining > 0) {
      s.frightRemaining -= dt;
      if (s.frightRemaining <= 0) {
        s.frightRemaining = 0;
        for (const name of GHOST_NAMES) s.ghosts[name].frightened = false;
        this.emit({ type: "frightEnded" });
      }
      return;
    }
    const flips = advanceSchedule(s.schedule, this.spec.schedule, dt);
    if (flips === 0) return;
    if (flips % 2 === 1) {
      for (const name of GHOST_NAMES) {
        const g = s.ghosts[name];
        if (g.state === "roaming") reverse(g.motion, this.maze);
      }
    }
    this.emit({ type: "modeChanged", mode: this.mode });
  }

  private waitingGhosts(): HouseGhost[] {
    return HOUSE_ORDER.filter((name) => this.state.ghosts[name].state === "waiting");
  }

  private releaseFromHouse(dt: number): void {
    const s = this.state;
    tickIdle(s.house, dt);
    const released = nextRelease(s.house, this.waitingGhosts(), this.spec.dotLimits, this.spec.houseIdleSeconds);
    if (!released) return;
    const g = s.ghosts[released];
    g.state = "exiting";
    g.transit = 0;
    this.emit({ type: "ghostReleased", ghost: released });
  }

  private moveGhost(g: Ghost, dt: number): void {
    switch (g.state) {
      case "waiting":
        return;
      case "exiting":
      case "entering":
        this.glideThroughDoor(g, dt);
        return;
      case "roaming":
      case "eyes":
        this.moveInMaze(g, dt);
        return;
    }
  }

  private glideThroughDoor(g: Ghost, dt: number): void {
    g.transit += this.config.houseTilesPerSecond * dt;
    if (g.transit < pathLength(exitPath(g.name, this.maze))) return;
    g.transit = 0;
    if (g.state === "entering") {
      // Revived: head straight back out, no longer blue.
      g.state = "exiting";
      g.frightened = false;
      return;
    }
    g.state = "roaming";
    g.motion = createMotion(this.maze.houseExit, "left");
    if (g.name === "clyde") this.state.elroySuspended = false;
  }

  private moveInMaze(g: Ghost, dt: number): void {
    const here = occupiedTile(g.motion, this.maze);
    const speed = ghostSpeed(g, {
      spec: this.spec,
      inTunnel: isTunnel(this.maze, here),
      elroy: this.elroy,
      eyesSpeed: this.config.eyesSpeed,
    });
    const home = this.maze.houseExit;
    advance(g.motion, speed * this.config.tilesPerSecond * dt, this.maze, (m) => {
      if (g.state === "eyes") {
        if (sameTile(m.tile, home)) return null;
        return steerToward(this.maze, m.tile, m.dir, home, { respectNoUp: false });
      }
      if (g.frightened) return wander(this.maze, m.tile, m.dir, this.rng);
      const target = ghostTarget(g.name, m.tile, this.mode, this.targetContext(), this.maze, this.elroy > 0);
      return steerToward(this.maze, m.tile, m.dir, target, { respectNoUp: true });
    });
    if (g.state === "eyes" && !g.motion.moving && sameTile(g.motion.tile, home)) {
      g.state = "entering";
      g.transit = 0;
    }
  }

  private resolveCollisions(): void {
    const s = this.state;
    const pac = this.pacPosition();
    for (const name of GHOST_NAMES) {
      const g = s.ghosts[name];
      if (g.state !== "roaming") continue;
      if (wrappedDistance(pac, positionOf(g.motion), this.maze) >= this.config.catchDistance) continue;
      if (g.frightened) {
        // 200, 400, 800, 1600 for consecutive ghosts on one energizer.
        const points = POINTS.firstGhost * 2 ** s.ghostsEatenThisFright;
        s.ghostsEatenThisFright += 1;
        g.frightened = false;
        g.state = "eyes";
        this.addScore(points);
        this.emit({ type: "ghostEaten", ghost: name, points });
      } else {
        s.lives -= 1;
        this.emit({ type: "pacDied" });
        this.enter("dying", this.config.dyingSeconds);
        return;
      }
    }
  }

  private addScore(points: number): void {
    const s = this.state;
    s.score += points;
    if (!s.extraLifeAwarded && s.score >= this.config.extraLifeScore) {
      s.extraLifeAwarded = true;
      s.lives += 1;
      this.emit({ type: "extraLife" });
    }
  }

  private startLevel(level: number): void {
    const s = this.state;
    s.level = level;
    s.pellets = [...this.maze.pellets];
    s.pelletsLeft = countPellets(this.maze.pellets);
    s.house = createHouse();
    s.elroySuspended = false;
    this.resetActors();
    this.enter("ready", this.config.readySeconds);
  }

  private resetActors(): void {
    const s = this.state;
    s.pac = { motion: createMotion(this.maze.pacSpawn, "left"), desired: "left" };
    s.ghosts = this.freshGhosts();
    s.schedule = createSchedule();
    s.frightRemaining = 0;
    s.ghostsEatenThisFright = 0;
  }

  private freshGhosts(): Record<GhostName, Ghost> {
    const make = (name: GhostName): Ghost => ({
      name,
      state: name === "blinky" ? "roaming" : "waiting",
      frightened: false,
      motion: createMotion(name === "blinky" ? this.maze.houseExit : homeSlot(name, this.maze), "left"),
      transit: 0,
    });
    return { blinky: make("blinky"), pinky: make("pinky"), inky: make("inky"), clyde: make("clyde") };
  }

  private enter(phase: Phase, seconds: number): void {
    this.state.phase = phase;
    this.state.phaseTimer = seconds;
  }

  private emit(event: GameEvent): void {
    this.events.push(event);
  }
}

function validateConfig(c: GameConfig): void {
  const positive: (keyof GameConfig)[] = ["tilesPerSecond", "eyesSpeed", "houseTilesPerSecond", "catchDistance", "maxStepSeconds"];
  for (const key of positive) {
    const v = c[key];
    if (typeof v !== "number" || !(v > 0) || !Number.isFinite(v)) {
      throw new RangeError(`config.${key} must be a positive number, got ${String(v)}`);
    }
  }
  const nonNegative: (keyof GameConfig)[] = ["readySeconds", "dyingSeconds", "levelClearSeconds"];
  for (const key of nonNegative) {
    const v = c[key];
    if (typeof v !== "number" || !(v >= 0)) throw new RangeError(`config.${key} must be >= 0, got ${String(v)}`);
  }
  if (!Number.isInteger(c.startLives) || c.startLives < 1) throw new RangeError(`config.startLives must be an integer >= 1`);
  if (!Number.isInteger(c.startLevel) || c.startLevel < 1) throw new RangeError(`config.startLevel must be an integer >= 1`);
}
