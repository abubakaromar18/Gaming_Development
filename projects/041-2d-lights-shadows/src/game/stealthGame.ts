import {
  Rng,
  ShadowCaster,
  add,
  closestPointOnSegment,
  distance,
  angleDelta,
  pointInPolygon,
  polygonEdges,
  rectAround,
  rectEdges,
  rectanglePolygon,
  vec,
  type Light,
  type LightShape,
  type Segment,
  type Vec2,
} from "../core";
import { resolveCircle } from "./collision";
import { LevelError, type GuardSpec, type Level } from "./level";
import { PatrolPath } from "./patrol";

export interface GameInput {
  /** Desired direction; lengths above 1 are normalised. */
  readonly moveX: number;
  readonly moveY: number;
  readonly sneak: boolean;
}

export const NO_INPUT: GameInput = { moveX: 0, moveY: 0, sneak: false };

export interface GameConfig {
  readonly playerRadius: number;
  readonly walkSpeed: number;
  readonly sneakSpeed: number;
  readonly lanternRadius: number;
  /** Exposure (0–1) below which the player counts as hidden. */
  readonly exposureThreshold: number;
  /** Detection gained per second at full exposure. */
  readonly detectionRate: number;
  readonly sneakDetectionScale: number;
  /** Detection lost per second while hidden. */
  readonly detectionDecay: number;
  readonly gemRadius: number;
  readonly gemLightRadius: number;
}

export const DEFAULT_CONFIG: GameConfig = {
  playerRadius: 13,
  walkSpeed: 200,
  sneakSpeed: 95,
  lanternRadius: 150,
  exposureThreshold: 0.12,
  detectionRate: 1.6,
  sneakDetectionScale: 0.55,
  detectionDecay: 0.4,
  gemRadius: 9,
  gemLightRadius: 90,
};

export type GamePhase = "playing" | "caught" | "won";

export type GameEvent =
  | { readonly type: "gem"; readonly position: Vec2; readonly remaining: number }
  | { readonly type: "caught" }
  | { readonly type: "won" };

export interface Gem {
  readonly position: Vec2;
  /** Offset of its glow pulse, so gems do not throb in unison. */
  readonly pulsePhase: number;
  collected: boolean;
}

export interface Guard {
  readonly spec: GuardSpec;
  readonly path: PatrolPath;
  travelled: number;
  position: Vec2;
  /** Lantern facing; lags behind the travel direction by the turn rate. */
  heading: number;
}

/** Points on the player tested for light: centre and four around it. */
const EXPOSURE_PROBES = [vec(0, 0), vec(0.6, 0), vec(-0.6, 0), vec(0, 0.6), vec(0, -0.6)];

/**
 * A small stealth game whose rules run on the lighting engine: guards carry
 * spotlights, and the player is detected by standing in their light. The same
 * visibility polygons that the renderer fills decide whether you are seen, so
 * a shadow on screen is a shadow in the rules.
 *
 * Pure simulation: time arrives through `step(dt)`, randomness through `seed`.
 */
export class StealthGame {
  readonly caster: ShadowCaster;
  readonly gems: Gem[];
  readonly guards: Guard[];
  private readonly boundsEdges: Segment[];
  private wallPolygons: Vec2[][] = [];
  private guardShapes: LightShape[] = [];
  private _time = 0;
  private _player: Vec2;
  private _phase: GamePhase = "playing";
  private _detection = 0;
  private _exposure = 0;

  constructor(
    readonly level: Level,
    readonly seed: number,
    readonly config: GameConfig = DEFAULT_CONFIG,
  ) {
    const rng = new Rng(seed);
    this.caster = new ShadowCaster(level.bounds);
    this.boundsEdges = rectEdges(level.bounds);
    this._player = level.playerStart;
    this.guards = level.guards.map((spec) => {
      const path = new PatrolPath(spec.route);
      const travelled = rng.range(0, path.length);
      const { position, heading } = path.sample(travelled);
      return { spec, path, travelled, position, heading };
    });
    this.rebuildOccluders();
    this.gems = this.placeGems(rng);
    this.updateExposure(false);
  }

  get time(): number {
    return this._time;
  }
  get player(): Vec2 {
    return this._player;
  }
  get phase(): GamePhase {
    return this._phase;
  }
  /** 0 = unseen, 1 = caught. */
  get detection(): number {
    return this._detection;
  }
  /** Share of the player lit by guards this step, 0–1. */
  get exposure(): number {
    return this._exposure;
  }
  get gemsLeft(): number {
    return this.gems.filter((g) => !g.collected).length;
  }
  /** Every shadow-casting shape this step: walls, then spinners. */
  get occluders(): readonly (readonly Vec2[])[] {
    return this.wallPolygons;
  }
  /** Hard-shadow guard light shapes used for detection this step. */
  get detectionShapes(): readonly LightShape[] {
    return this.guardShapes;
  }

  step(input: GameInput, dt: number): GameEvent[] {
    if (!(dt >= 0) || !Number.isFinite(dt)) throw new RangeError(`dt must be finite and non-negative, got ${dt}`);
    const events: GameEvent[] = [];
    this._time += dt;
    this.rebuildOccluders();
    for (const g of this.guards) this.moveGuard(g, dt);

    if (this._phase !== "playing") {
      this.updateExposure(false);
      return events;
    }

    this.movePlayer(input, dt);
    this.updateExposure(true);

    const hidden = this._exposure <= this.config.exposureThreshold;
    if (hidden) {
      this._detection = Math.max(0, this._detection - this.config.detectionDecay * dt);
    } else {
      const scale = input.sneak ? this.config.sneakDetectionScale : 1;
      this._detection = Math.min(1, this._detection + this._exposure * this.config.detectionRate * scale * dt);
    }
    if (this._detection >= 1) {
      this._phase = "caught";
      events.push({ type: "caught" });
      return events;
    }

    for (const gem of this.gems) {
      if (gem.collected) continue;
      if (distance(gem.position, this._player) <= this.config.playerRadius + this.config.gemRadius) {
        gem.collected = true;
        events.push({ type: "gem", position: gem.position, remaining: this.gemsLeft });
      }
    }
    if (this.gemsLeft === 0) {
      this._phase = "won";
      events.push({ type: "won" });
    }
    return events;
  }

  /** Every light to render this step: guards' spotlights, the player's lantern, glowing gems. */
  lights(sneaking = false): Light[] {
    const out: Light[] = this.guards.map((g) => this.guardLight(g));
    out.push({
      position: this._player,
      radius: sneaking ? this.config.lanternRadius * 0.6 : this.config.lanternRadius,
      color: [1, 0.72, 0.4],
      intensity: 0.85,
      softRadius: 5,
      cone: null,
    });
    for (const gem of this.gems) {
      if (gem.collected) continue;
      out.push({
        position: gem.position,
        radius: this.config.gemLightRadius,
        color: [0.35, 0.9, 1],
        intensity: 0.45 + 0.15 * Math.sin(this._time * 2.5 + gem.pulsePhase),
        softRadius: 2,
        cone: null,
      });
    }
    return out;
  }

  private guardLight(g: Guard): Light {
    const s = g.spec;
    return {
      position: g.position,
      radius: s.radius,
      color: s.color,
      intensity: s.intensity,
      softRadius: s.softRadius,
      cone: { direction: g.heading, innerAngle: s.innerAngle, outerAngle: s.outerAngle },
    };
  }

  private rebuildOccluders(): void {
    const spinners = this.level.spinners.map((s) =>
      rectanglePolygon(s.center, s.length, s.thickness, s.phase + s.angularSpeed * this._time),
    );
    this.wallPolygons = [...this.level.walls.map((w) => [...w]), ...spinners];
    this.caster.setOccluders(this.wallPolygons.flatMap((p) => polygonEdges(p)));
  }

  private moveGuard(g: Guard, dt: number): void {
    g.travelled += g.spec.speed * dt;
    const { position, heading } = g.path.sample(g.travelled);
    g.position = position;
    const turn = angleDelta(g.heading, heading);
    const maxTurn = g.spec.turnRate * dt;
    g.heading += Math.max(-maxTurn, Math.min(maxTurn, turn));
  }

  private movePlayer(input: GameInput, dt: number): void {
    const r = this.config.playerRadius;
    const len = Math.hypot(input.moveX, input.moveY);
    const k = len > 1 ? 1 / len : 1;
    const speed = input.sneak ? this.config.sneakSpeed : this.config.walkSpeed;
    const dx = input.moveX * k * speed * dt;
    const dy = input.moveY * k * speed * dt;
    // Sub-steps no longer than half the radius, so the player cannot tunnel
    // through a thin wall in one step. At least one, so spinners still push.
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (r * 0.5)));
    for (let i = 0; i < steps; i++) {
      const previous = this._player;
      const wanted = add(previous, vec(dx / steps, dy / steps));
      const nearby = [...this.caster.segmentsNear(rectAround(wanted, r + 2)), ...this.boundsEdges];
      const resolved = resolveCircle(wanted, r, nearby);
      // Squeezed between a spinner and a wall, resolution can fail; refuse the
      // move rather than end up inside a wall.
      this._player = this.wallPolygons.some((w) => pointInPolygon(resolved, w)) ? previous : resolved;
    }
  }

  private updateExposure(measure: boolean): void {
    this.guardShapes = this.guards.map((g) => this.caster.cast(this.guardLight(g), 1));
    if (!measure) {
      this._exposure = 0;
      return;
    }
    const r = this.config.playerRadius;
    let sum = 0;
    for (const probe of EXPOSURE_PROBES) {
      const p = vec(this._player.x + probe.x * r, this._player.y + probe.y * r);
      let lit = 0;
      for (const shape of this.guardShapes) lit += this.caster.illumination(p, shape);
      sum += Math.min(1, lit);
    }
    this._exposure = sum / EXPOSURE_PROBES.length;
  }

  private placeGems(rng: Rng): Gem[] {
    const { bounds, spinners, playerStart, gemCount } = this.level;
    const edges = this.level.walls.flatMap((w) => polygonEdges(w));
    const gems: Gem[] = [];
    const inset = 40;
    for (let attempt = 0; gems.length < gemCount; attempt++) {
      if (attempt > 20_000) {
        throw new LevelError("gemCount", `could only place ${gems.length} of ${gemCount} gems in the free space`);
      }
      const p = vec(rng.range(bounds.minX + inset, bounds.maxX - inset), rng.range(bounds.minY + inset, bounds.maxY - inset));
      const clear =
        distance(p, playerStart) > 220 &&
        !this.level.walls.some((w) => pointInPolygon(p, w)) &&
        edges.every((e) => distance(closestPointOnSegment(p, e), p) > 28) &&
        spinners.every((s) => distance(p, s.center) > s.length / 2 + 24) &&
        gems.every((g) => distance(g.position, p) > 110);
      if (clear) gems.push({ position: p, pulsePhase: rng.range(0, 2 * Math.PI), collected: false });
    }
    return gems;
  }
}
