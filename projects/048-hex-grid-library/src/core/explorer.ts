/**
 * The interactive demo's model: a unit on a terrain map, a hovered hex, and the
 * query being visualised. The view only reads `overlay()` and `unitPose()`;
 * everything that changes over time goes through `update(dt)`.
 */
import { hexLine } from "./fractional";
import { distance, equals, hexKey, parseHexKey, type Hex } from "./hex";
import { fieldOfView } from "./fov";
import { range, ring } from "./rings";
import { findPath, reachable } from "./search";
import type { World } from "./world";

export type Mode = "line" | "ring" | "range" | "path" | "reach" | "fov";
export const MODES: readonly Mode[] = ["line", "ring", "range", "path", "reach", "fov"];

export interface ExplorerConfig {
  /** Walking speed in grass-cost steps per second; costlier terrain is crossed proportionally slower. */
  readonly walkSpeed: number;
  /** Movement points for the `reach` overlay. */
  readonly movePoints: number;
  /** Sight radius for the `fov` overlay. */
  readonly sightRadius: number;
}

export const DEFAULT_EXPLORER: ExplorerConfig = { walkSpeed: 6, movePoints: 6, sightRadius: 7 };

export interface Overlay {
  readonly mode: Mode;
  /** The hexes the query selected, in a meaningful order where there is one (line, ring, path). */
  readonly hexes: readonly Hex[];
  /** Optional per-hex text, keyed by `hexKey`: movement costs for `reach`. */
  readonly labels: ReadonlyMap<string, string>;
}

/** Where the unit is drawn: between `from` and `to`, `t` of the way along. */
export interface UnitPose {
  readonly from: Hex;
  readonly to: Hex;
  readonly t: number;
}

export class Explorer {
  #unit: Hex;
  #hovered: Hex | null = null;
  #mode: Mode = "path";
  #route: Hex[] = [];
  #progress = 0;

  constructor(
    readonly world: World,
    readonly config: ExplorerConfig = DEFAULT_EXPLORER,
  ) {
    if (!(config.walkSpeed > 0)) throw new RangeError("walkSpeed must be positive");
    if (!(config.movePoints >= 0) || !Number.isInteger(config.sightRadius) || config.sightRadius < 0) {
      throw new RangeError("movePoints must be ≥ 0 and sightRadius a non-negative integer");
    }
    this.#unit = world.startHex();
  }

  get unit(): Hex {
    return this.#unit;
  }

  get mode(): Mode {
    return this.#mode;
  }

  get hovered(): Hex | null {
    return this.#hovered;
  }

  get isWalking(): boolean {
    return this.#route.length > 0;
  }

  setMode(mode: Mode): void {
    this.#mode = mode;
  }

  /** Hovering off the map clears the hover, so queries never point outside the world. */
  hover(h: Hex | null): void {
    this.#hovered = h && this.world.contains(h) ? h : null;
  }

  /**
   * Orders the unit to walk to `target`. Returns false (and changes nothing) when
   * the target can't be reached. A new order mid-walk starts from the hex the
   * unit is stepping into, so it never snaps backwards.
   */
  moveTo(target: Hex): boolean {
    const walking = this.#route.length > 0;
    const from = this.#route[0] ?? this.#unit;
    if (!walking && equals(from, target)) return false;
    const result = findPath(from, target, this.world.stepCost);
    if (!result) return false;
    // Mid-walk, keep the step in progress (`from`) and replace everything after it.
    this.#route = walking ? result.path : result.path.slice(1);
    if (!walking) this.#progress = 0;
    return true;
  }

  /** Advances the walk. Leftover time after finishing a step carries into the next one. */
  update(dt: number): void {
    if (!(dt >= 0) || !Number.isFinite(dt)) throw new RangeError(`dt must be finite and ≥ 0, got ${dt}`);
    let time = dt;
    while (this.#route.length > 0 && time > 0) {
      const next = this.#route[0]!;
      const stepSeconds = this.world.stepCost(this.#unit, next) / this.config.walkSpeed;
      const remaining = (1 - this.#progress) * stepSeconds;
      if (time < remaining) {
        this.#progress += time / stepSeconds;
        return;
      }
      time -= remaining;
      this.#unit = next;
      this.#route.shift();
      this.#progress = 0;
    }
  }

  unitPose(): UnitPose {
    const next = this.#route[0];
    return next ? { from: this.#unit, to: next, t: this.#progress } : { from: this.#unit, to: this.#unit, t: 0 };
  }

  /** The current query's result, computed fresh from the current state. */
  overlay(): Overlay {
    const mode = this.#mode;
    const unit = this.#unit;
    const target = this.#hovered;
    const none: Overlay = { mode, hexes: [], labels: new Map() };
    const onMap = (hexes: Hex[]): Hex[] => hexes.filter((h) => this.world.contains(h));

    switch (mode) {
      case "line":
        return target ? { mode, hexes: hexLine(unit, target), labels: new Map() } : none;
      case "ring":
        return target ? { mode, hexes: onMap(ring(unit, distance(unit, target))), labels: new Map() } : none;
      case "range":
        return target ? { mode, hexes: onMap(range(unit, distance(unit, target))), labels: new Map() } : none;
      case "path": {
        const result = target ? findPath(unit, target, this.world.stepCost) : null;
        if (!result) return none;
        return { mode, hexes: result.path, labels: new Map([[hexKey(target!), String(result.cost)]]) };
      }
      case "reach": {
        const costs = reachable(unit, this.config.movePoints, this.world.stepCost);
        const labels = new Map([...costs].map(([key, cost]) => [key, String(cost)]));
        return { mode, hexes: [...costs.keys()].map(parseHexKey), labels };
      }
      case "fov": {
        const visible = fieldOfView(unit, this.config.sightRadius, this.world.isOpaque);
        return { mode, hexes: onMap([...visible].map(parseHexKey)), labels: new Map() };
      }
    }
  }
}
