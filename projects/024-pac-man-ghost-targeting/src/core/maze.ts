/**
 * Maze parsing and tile queries.
 *
 * A maze is authored as ASCII rows (see layout.ts). Parsing validates the
 * layout once and turns it into flat typed arrays so the per-frame queries
 * (is this tile open? is it a tunnel?) are simple index lookups.
 *
 * Legend:
 *   #  wall                      .  path with a dot
 *   o  path with an energizer    (space) empty path
 *   t  tunnel path (ghosts slow down here)
 *   n  path where ghosts may not turn up (empty)
 *   N  same, but with a dot
 *   P  Pac-Man spawn (empty path)
 *   G  ghost-house exit, directly above the door (empty path)
 *   -  ghost-house door          H  ghost-house interior
 */
import { type Tile } from "./direction";

export type Cell = "wall" | "path" | "door" | "house";
export type Pellet = "none" | "dot" | "energizer";

export interface Maze {
  readonly width: number;
  readonly height: number;
  readonly cells: readonly Cell[];
  /** Pellets present at the start of every level. */
  readonly pellets: readonly Pellet[];
  readonly tunnel: readonly boolean[];
  readonly noUp: readonly boolean[];
  readonly pacSpawn: Tile;
  /** Where ghosts appear when they leave the house (and Blinky's spawn). */
  readonly houseExit: Tile;
  /** The door tile directly below houseExit. */
  readonly door: Tile;
  /** Waiting spots inside the house: left, centre, right. */
  readonly houseSlots: readonly [Tile, Tile, Tile];
}

export class MazeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MazeError";
  }
}

interface CellSpec {
  readonly cell: Cell;
  readonly pellet: Pellet;
  readonly tunnel?: boolean;
  readonly noUp?: boolean;
}

const LEGEND: Readonly<Record<string, CellSpec>> = {
  "#": { cell: "wall", pellet: "none" },
  ".": { cell: "path", pellet: "dot" },
  o: { cell: "path", pellet: "energizer" },
  " ": { cell: "path", pellet: "none" },
  t: { cell: "path", pellet: "none", tunnel: true },
  n: { cell: "path", pellet: "none", noUp: true },
  N: { cell: "path", pellet: "dot", noUp: true },
  P: { cell: "path", pellet: "none" },
  G: { cell: "path", pellet: "none" },
  "-": { cell: "door", pellet: "none" },
  H: { cell: "house", pellet: "none" },
};

export function parseMaze(rows: readonly string[]): Maze {
  if (rows.length < 3) throw new MazeError("maze needs at least 3 rows");
  const width = rows[0]!.length;
  if (width < 3) throw new MazeError("maze needs at least 3 columns");

  const cells: Cell[] = [];
  const pellets: Pellet[] = [];
  const tunnel: boolean[] = [];
  const noUp: boolean[] = [];
  let pacSpawn: Tile | undefined;
  let houseExit: Tile | undefined;

  rows.forEach((row, y) => {
    if (row.length !== width) {
      throw new MazeError(`row ${y} has ${row.length} columns, expected ${width}`);
    }
    [...row].forEach((ch, x) => {
      const spec = LEGEND[ch];
      if (!spec) throw new MazeError(`unknown character '${ch}' at row ${y}, column ${x}`);
      cells.push(spec.cell);
      pellets.push(spec.pellet);
      tunnel.push(spec.tunnel ?? false);
      noUp.push(spec.noUp ?? false);
      if (ch === "P") {
        if (pacSpawn) throw new MazeError(`second Pac-Man spawn 'P' at row ${y}, column ${x}`);
        pacSpawn = { x, y };
      }
      if (ch === "G") {
        if (houseExit) throw new MazeError(`second house exit 'G' at row ${y}, column ${x}`);
        houseExit = { x, y };
      }
    });
  });

  if (!pacSpawn) throw new MazeError("maze has no Pac-Man spawn 'P'");
  if (!houseExit) throw new MazeError("maze has no ghost-house exit 'G'");

  const height = rows.length;
  const at = (x: number, y: number): Cell | undefined =>
    x >= 0 && x < width && y >= 0 && y < height ? cells[y * width + x] : undefined;

  const door = { x: houseExit.x, y: houseExit.y + 1 };
  if (at(door.x, door.y) !== "door") {
    throw new MazeError(`the tile below the house exit (row ${door.y}, column ${door.x}) must be a door '-'`);
  }
  // Slots sit on the house's middle row; the house is three interior rows tall.
  const slotY = door.y + 2;
  const houseSlots: [Tile, Tile, Tile] = [
    { x: door.x - 2, y: slotY },
    { x: door.x, y: slotY },
    { x: door.x + 2, y: slotY },
  ];
  for (const slot of houseSlots) {
    if (at(slot.x, slot.y) !== "house") {
      throw new MazeError(`ghost-house slot at row ${slot.y}, column ${slot.x} must be interior 'H'`);
    }
  }

  // An open tile on the left edge wraps to the right edge, so both must be open.
  for (let y = 0; y < height; y++) {
    const leftOpen = at(0, y) === "path";
    const rightOpen = at(width - 1, y) === "path";
    if (leftOpen !== rightOpen) throw new MazeError(`row ${y} has a tunnel opening on one side only`);
  }

  return { width, height, cells, pellets, tunnel, noUp, pacSpawn, houseExit, door, houseSlots };
}

/** Horizontal wrap-around for tunnels. */
export function wrapX(maze: Maze, x: number): number {
  return ((x % maze.width) + maze.width) % maze.width;
}

export function wrapTile(maze: Maze, tile: Tile): Tile {
  return { x: wrapX(maze, tile.x), y: tile.y };
}

export function indexOf(maze: Maze, tile: Tile): number {
  return tile.y * maze.width + wrapX(maze, tile.x);
}

/** Rows outside the maze count as wall; columns wrap. */
export function cellAt(maze: Maze, tile: Tile): Cell {
  if (tile.y < 0 || tile.y >= maze.height) return "wall";
  return maze.cells[indexOf(maze, tile)]!;
}

/** Actors in the maze proper (Pac-Man, roaming ghosts, eyes) only walk on path tiles. */
export function isOpen(maze: Maze, tile: Tile): boolean {
  return cellAt(maze, tile) === "path";
}

export function isTunnel(maze: Maze, tile: Tile): boolean {
  return tile.y >= 0 && tile.y < maze.height && maze.tunnel[indexOf(maze, tile)] === true;
}

export function isNoUp(maze: Maze, tile: Tile): boolean {
  return tile.y >= 0 && tile.y < maze.height && maze.noUp[indexOf(maze, tile)] === true;
}

export function countPellets(pellets: readonly Pellet[]): number {
  return pellets.reduce((n, p) => (p === "none" ? n : n + 1), 0);
}
