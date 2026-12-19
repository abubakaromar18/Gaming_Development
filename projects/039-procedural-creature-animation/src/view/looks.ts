/** How each species is painted. Presentation only: the core never sees colors. */
export type Pattern = "spots" | "bands" | "plates";

export interface Look {
  readonly body: string;
  readonly outline: string;
  readonly pattern: Pattern;
  readonly patternColor: string;
  readonly leg: string;
  readonly legWidth: number;
  /** Toes per foot; zero draws a plain foot pad. */
  readonly toes: number;
  readonly toeLength: number;
  readonly eye: string;
  readonly tongue: boolean;
}

const FALLBACK: Look = {
  body: "#9a8f7a",
  outline: "#4a4337",
  pattern: "spots",
  patternColor: "#6f6656",
  leg: "#7d7462",
  legWidth: 3,
  toes: 0,
  toeLength: 0,
  eye: "#1b1712",
  tongue: false,
};

const LOOKS: Readonly<Record<string, Look>> = {
  lizard: {
    body: "#6fae55",
    outline: "#2f5a2a",
    pattern: "spots",
    patternColor: "#3f7d3a",
    leg: "#5c9547",
    legWidth: 4.5,
    toes: 5,
    toeLength: 5,
    eye: "#1a1a12",
    tongue: false,
  },
  snake: {
    body: "#d4a04a",
    outline: "#6b4a1c",
    pattern: "bands",
    patternColor: "#7a3f1e",
    leg: "#000000",
    legWidth: 0,
    toes: 0,
    toeLength: 0,
    eye: "#1a1208",
    tongue: true,
  },
  centipede: {
    body: "#b4512f",
    outline: "#4f1f12",
    pattern: "plates",
    patternColor: "#6e2a17",
    leg: "#d98a4a",
    legWidth: 1.6,
    toes: 0,
    toeLength: 0,
    eye: "#1a0c06",
    tongue: false,
  },
};

export function lookFor(species: string): Look {
  return LOOKS[species] ?? FALLBACK;
}
