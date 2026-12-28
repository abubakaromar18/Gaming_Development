import { hex, HexMap, mulberry32, World, type Hex, type Rng, type Terrain } from "../src/core";

/** Random hexes from a seeded RNG, for property-style tests that stay reproducible. */
export function randomHexes(count: number, spread: number, rng: Rng = mulberry32(1234)): Hex[] {
  const pick = () => Math.floor(rng() * (2 * spread + 1)) - spread;
  return Array.from({ length: count }, () => hex(pick(), pick()));
}

/**
 * Builds a world from ASCII art in doubled-width coordinates (pointy-top rows).
 * Each row r lists its tiles; the row is indented by r characters so that column
 * position = 2q + r. Legend: `.` grass, `f` forest, `h` hills, `#` mountain, `~` water.
 */
export function worldFromArt(rows: readonly string[]): World {
  const legend: Record<string, Terrain> = { ".": "grass", f: "forest", h: "hills", "#": "mountain", "~": "water" };
  const tiles = new HexMap<Terrain>();
  rows.forEach((line, r) => {
    for (let col = 0; col < line.length; col++) {
      const ch = line[col]!;
      if (ch === " ") continue;
      const terrain = legend[ch];
      if (!terrain) throw new Error(`unknown tile '${ch}'`);
      if ((col - r) % 2 !== 0) throw new Error(`tile '${ch}' at col ${col}, row ${r} is off the doubled grid`);
      tiles.set(hex((col - r) / 2, r), terrain);
    }
  });
  return new World(tiles);
}
