import type { LifePoint, RibbonMesh, Vec2 } from "../src/core";
import { vec } from "../src/core";

export const STEP = 1 / 120;

export const pts = (coords: readonly (readonly [number, number])[], life = 0): LifePoint<Vec2>[] =>
  coords.map(([x, y]) => ({ value: vec(x, y), life }));

export const vertex = (mesh: RibbonMesh, i: number): Vec2 => vec(mesh.positions[i * 2]!, mesh.positions[i * 2 + 1]!);

/** Signed area of triangle (a, b, c): the sign gives its winding. */
export const signedArea = (a: Vec2, b: Vec2, c: Vec2): number => ((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
