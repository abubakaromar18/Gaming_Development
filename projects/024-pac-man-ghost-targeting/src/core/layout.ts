/**
 * The default maze: an original 27×29 layout in the arcade style (side
 * tunnels, a ghost house under a "no-up" corridor, four energizers).
 *
 * Only the left half plus the centre column is written out; `mirror` builds
 * the right half, so the maze is symmetric by construction.
 */
const LEFT_HALF: readonly string[] = [
  "##############",
  "#......#.....#",
  "#.####.#.###.#",
  "#o####.#.###.#",
  "#.............",
  "#.####.##.####",
  "#.####.##....#",
  "#......#####.#",
  "#####.##.....#",
  "#####.##.###.#",
  "#####.##   nnG",
  "#####.## ###--",
  "#####.## #HHHH",
  "ttttt.   #HHHH",
  "#####.## #HHHH",
  "#####.## #####",
  "#####.##      ",
  "#####.## #####",
  "#####.## #####",
  "#............#",
  "#.##.#.#####.#",
  "#o...#.....NNP",
  "###.##.##.####",
  "###.##.##.####",
  "#......##....#",
  "#.#######.##.#",
  "#.#######.##.#",
  "#............#",
  "##############",
];

/** Reflect a half row (whose last character is the centre column) into a full row. */
export function mirror(halfRow: string): string {
  const left = halfRow.slice(0, -1);
  return halfRow + [...left].reverse().join("");
}

export const DEFAULT_LAYOUT: readonly string[] = LEFT_HALF.map(mirror);
