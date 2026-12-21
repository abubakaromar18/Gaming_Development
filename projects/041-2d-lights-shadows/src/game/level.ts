import {
  isConvex,
  pointInPolygon,
  rect,
  rectContainsStrict,
  vec,
  withPositiveWinding,
  type Rect,
  type Rgb,
  type Vec2,
} from "../core";

/** A bar that rotates about its centre, sweeping its shadow across the room. */
export interface SpinnerSpec {
  readonly center: Vec2;
  readonly length: number;
  readonly thickness: number;
  /** Radians per second; negative spins the other way. */
  readonly angularSpeed: number;
  readonly phase: number;
}

export interface GuardSpec {
  /** Closed loop of waypoints; two points give a back-and-forth patrol. */
  readonly route: readonly Vec2[];
  readonly speed: number;
  /** Max turn rate of the lantern, radians per second. */
  readonly turnRate: number;
  readonly radius: number;
  readonly color: Rgb;
  readonly intensity: number;
  readonly innerAngle: number;
  readonly outerAngle: number;
  readonly softRadius: number;
}

export interface Level {
  readonly name: string;
  readonly bounds: Rect;
  readonly playerStart: Vec2;
  /** Convex, positively wound wall polygons. */
  readonly walls: readonly (readonly Vec2[])[];
  readonly spinners: readonly SpinnerSpec[];
  readonly guards: readonly GuardSpec[];
  readonly gemCount: number;
}

export class LevelError extends Error {
  override readonly name = "LevelError";
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(`${path}: ${message}`);
  }
}

/**
 * Parses untrusted level data (such as a JSON file) into a `Level`, or throws a
 * `LevelError` naming the exact offending field. The game code after this
 * point can assume every invariant listed on `Level`.
 */
export function parseLevel(data: unknown): Level {
  const root = obj(data, "level");
  const name = str(root.name, "name");
  const width = positive(root.width, "width");
  const height = positive(root.height, "height");
  const bounds = rect(0, 0, width, height);

  const walls = arr(root.walls, "walls").map((w, i) => {
    const path = `walls[${i}]`;
    const points = arr(w, path).map((p, j) => point(p, `${path}[${j}]`));
    if (points.length < 3) throw new LevelError(path, "a wall needs at least 3 points");
    if (!isConvex(points)) throw new LevelError(path, "walls must be convex; split concave shapes into several walls");
    points.forEach((p, j) => insideBounds(p, bounds, `${path}[${j}]`));
    return withPositiveWinding(points);
  });

  const playerStart = point(root.playerStart, "playerStart");
  insideBounds(playerStart, bounds, "playerStart");
  if (walls.some((w) => pointInPolygon(playerStart, w))) {
    throw new LevelError("playerStart", "the player cannot start inside a wall");
  }

  const spinners = arr(root.spinners ?? [], "spinners").map((s, i) => {
    const path = `spinners[${i}]`;
    const o = obj(s, path);
    const center = point(o.center, `${path}.center`);
    insideBounds(center, bounds, `${path}.center`);
    return {
      center,
      length: positive(o.length, `${path}.length`),
      thickness: positive(o.thickness, `${path}.thickness`),
      angularSpeed: num(o.angularSpeed, `${path}.angularSpeed`),
      phase: num(o.phase ?? 0, `${path}.phase`),
    };
  });

  const guards = arr(root.guards, "guards").map((g, i) => {
    const path = `guards[${i}]`;
    const o = obj(g, path);
    const route = arr(o.route, `${path}.route`).map((p, j) => point(p, `${path}.route[${j}]`));
    if (route.length < 2) throw new LevelError(`${path}.route`, "a route needs at least 2 waypoints");
    route.forEach((p, j) => insideBounds(p, bounds, `${path}.route[${j}]`));
    const color = arr(o.color, `${path}.color`).map((c, j) => nonNegative(c, `${path}.color[${j}]`));
    if (color.length !== 3) throw new LevelError(`${path}.color`, "expected [r, g, b]");
    const radius = positive(o.radius, `${path}.radius`);
    const innerAngle = nonNegative(o.innerAngle, `${path}.innerAngle`);
    const outerAngle = positive(o.outerAngle, `${path}.outerAngle`);
    if (!(innerAngle < outerAngle && outerAngle <= Math.PI)) {
      throw new LevelError(`${path}.outerAngle`, "need innerAngle < outerAngle ≤ π");
    }
    const softRadius = nonNegative(o.softRadius ?? 0, `${path}.softRadius`);
    if (softRadius >= radius) throw new LevelError(`${path}.softRadius`, "must be smaller than radius");
    return {
      route,
      speed: positive(o.speed, `${path}.speed`),
      turnRate: positive(o.turnRate, `${path}.turnRate`),
      radius,
      color: [color[0]!, color[1]!, color[2]!] as const,
      intensity: positive(o.intensity, `${path}.intensity`),
      innerAngle,
      outerAngle,
      softRadius,
    };
  });

  const gemCount = num(root.gemCount, "gemCount");
  if (!Number.isInteger(gemCount) || gemCount < 1) throw new LevelError("gemCount", "must be a positive integer");

  return { name, bounds, playerStart, walls, spinners, guards, gemCount };
}

type Obj = Record<string, unknown>;

function obj(v: unknown, path: string): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new LevelError(path, "expected an object");
  return v as Obj;
}

function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) throw new LevelError(path, "expected an array");
  return v;
}

function str(v: unknown, path: string): string {
  if (typeof v !== "string" || v.length === 0) throw new LevelError(path, "expected a non-empty string");
  return v;
}

function num(v: unknown, path: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new LevelError(path, "expected a finite number");
  return v;
}

function positive(v: unknown, path: string): number {
  const n = num(v, path);
  if (n <= 0) throw new LevelError(path, "must be positive");
  return n;
}

function nonNegative(v: unknown, path: string): number {
  const n = num(v, path);
  if (n < 0) throw new LevelError(path, "must not be negative");
  return n;
}

function point(v: unknown, path: string): Vec2 {
  const a = arr(v, path);
  if (a.length !== 2) throw new LevelError(path, "expected [x, y]");
  return vec(num(a[0], `${path}[0]`), num(a[1], `${path}[1]`));
}

function insideBounds(p: Vec2, bounds: Rect, path: string): void {
  if (!rectContainsStrict(bounds, p)) throw new LevelError(path, "must be strictly inside the level");
}
