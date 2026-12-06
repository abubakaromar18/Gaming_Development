# 026 — Bitboard Chess Move Generator

> A strictly legal chess move generator built on 64-bit bitboards and magic sliding-piece lookups, proven correct against published perft counts — about 600 million nodes, zero mismatches.

**Stack:** Rust · **Level:** Intermediate · **Track:** Foundations

## What it is

A dependency-free Rust library that represents a chess position as a handful of `u64` bitboards, generates every legal move (castling, en passant, promotions, pins, double check), and counts move trees with **perft**. A small `perft` CLI shows boards, lists moves, runs perft/divide, and benchmarks the generator against the six standard reference positions.

```
$ perft show --moves e2e4 c7c5 g1f3
  +-----------------+
8 | r n b q k b n r |
7 | p p . p p p p p |
6 | . . . . . . . . |
5 | . . p . . . . . |
4 | . . . . P . . . |
3 | . . . . . N . . |
2 | P P P P . P P P |
1 | R N B Q K B . R |
  +-----------------+
    a b c d e f g h
rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2

$ perft bench 6
initial position                                 d6    119060324       ok    112.3 Mnps
kiwipete                                         d5    193690690       ok    168.4 Mnps
position 3 (en passant & rook endgame)           d6     11030083       ok     81.1 Mnps
position 4 (promotions & castling under fire)    d5     15833292       ok    140.5 Mnps
position 5                                       d5     89941194       ok    138.4 Mnps
position 6                                       d5    164075551       ok    156.3 Mnps

nodes: 593631134  time: 4.391s  speed: 135.2 Mnps
```

(Speeds are from one run in the cloud build container and vary by machine.)

## Gaming technique

### Bitboards
A chessboard has 64 squares and a CPU register has 64 bits. A **bitboard** is a set of squares stored as one `u64`, with bit `i` standing for square `i` (a1 = 0 … h8 = 63). A position is twelve such sets (six piece kinds × two colours, stored here as six kind boards plus two colour boards). Board-wide questions become a few instructions:

```rust
let targets = knight_attacks(sq) & !own_pieces & check_mask & pin_ray;
```

Popcount, "lowest set bit", and bitwise AND/OR/NOT replace nested loops over squares. Every strong chess engine since the 1970s (Chess 4.x, Crafty, Stockfish) uses this representation. The same idea also appears in games that aren't chess: Othello and Connect Four solvers, tile collision masks, and fog-of-war visibility sets.

### Magic bitboards for sliding pieces
Knights, kings and pawn captures never get blocked, so their attacks are compile-time tables (`const fn`). Bishops, rooks and queens stop at the first blocker, so their attacks depend on the occupancy along their rays. **Magic bitboards** reduce that to one lookup too:

1. Mask the occupancy down to the squares that can block (the ray squares, minus the board edge).
2. Multiply by a per-square **magic** number and keep the top *n* bits. That gives a perfect hash of every relevant blocker pattern.
3. Look up the precomputed attack set.

The magics are found at start-up by trial and error with a **seeded RNG**, which takes milliseconds. Tables built from different seeds have different magics but must encode the same attacks, and a test checks exactly that.

### Strictly legal generation
Rather than generating *pseudo-legal* moves and rejecting those that leave the king in check, the generator computes three things once per position:

| Mask | Meaning |
|------|---------|
| **checkers** | enemy pieces giving check. Two checkers: only the king moves. |
| **check mask** | squares that capture the single checker or block its ray; all non-king moves must land here |
| **pin rays** | for each pinned piece, the line it may still move along |

King moves are tested with the king *removed* from the occupancy, so the king can't "hide" behind itself on a slider's ray. En passant is the one move these masks can't describe, because it removes two pawns from one rank and can expose the king sideways. It is verified by making it and testing.

Because every generated move is legal, **perft bulk counting** is exact: at depth 1 the leaf count is just the move-list length, so the last ply is never played.

### Perft
Perft counts the leaves of the legal move tree to a fixed depth. Published counts exist for standard positions, and a single missing or extra move anywhere in a 100-million-node tree changes the total. That makes perft the accepted acceptance test for move generators. `divide` splits the count by root move, so you can diff against another engine and drill down to the faulty branch.

### Zobrist hashing
Each (piece, square), the side to move, each castling-rights mask and each en-passant file gets a random 64-bit key. A position's hash is the XOR of its features, and `make_move` updates it in O(1). Engines use this for transposition tables and repetition detection. Here a test checks that the incremental hash equals a from-scratch recomputation at every node of a depth-3 tree.

## Software engineering concepts

- **Newtype wrappers.** `Bitboard(u64)`, `Square(u8)`, `Move(u16)` and `CastlingRights(u8)` cost nothing at runtime but stop a square index from being passed where a bitboard is expected. Operator traits (`&`, `|`, `^`, `!`) and `Iterator` (pop lowest bit) make set algebra read naturally.
- **Redundant, consistent representations.** Bitboards drive set-wise move generation. A 64-entry mailbox answers "what is on e4?" in O(1). Both are written only through `put_piece`/`remove_piece`, which also update the hash, so the views can't drift apart.
- **Copy-make, immutable positions.** `make_move(&self) -> Position` returns a new value and never mutates. That removes the undo stack and a whole class of "forgot to restore X" bugs. A test asserts the original is untouched.
- **Lazy, read-only global tables.** Slider and between-square tables are built once through `std::sync::OnceLock`. They are thread-safe, need no `unsafe`, and are immutable after construction.
- **Injected randomness.** `SliderTable::generate` and `ZobristKeys::generate` take a `&mut SplitMix64`. Shipped tables use fixed seeds, so they are reproducible, and tests generate tables from other seeds to check that results don't depend on the seed.
- **Reference-implementation testing.** The magic lookup is checked against `slider_attacks_slow`, a ray walker that is plainly correct, on thousands of random occupancies. The fast path is trusted because it agrees with the obvious one.
- **Property tests from symmetry.** Chess is symmetric under colour mirroring. Every reference and edge-case position is also run mirrored, and the counts must match. This catches White/Black asymmetry bugs (wrong pawn direction, wrong castling rank) that a single position can hide.
- **Validation at the boundary.** `from_fen` returns a typed `FenError` (wrong field count, bad rank, two kings, pawn on the back rank, side not to move in check …). Past that boundary the core can assume a well-formed board.
- **Stack-allocated move list.** `MoveList` is a 256-slot array, more than the 218-move maximum of any legal position, so generation never touches the heap.
- **Pure core, thin shell.** `src/core/` has no I/O and no clock. `src/main.rs` is the only code that reads `Instant::now()` or prints.

**Trade-offs**
- *Runtime vs. hard-coded magics.* Searching for magics at start-up keeps the source readable and lets tests regenerate tables, at the cost of a few milliseconds on first use. Engines often paste in known magics or use the x86 PEXT instruction instead, which is faster but not portable.
- *Copy-make vs. make/unmake.* Copying a ~200-byte position per move is simple and fast enough here. Make/unmake with an undo stack touches less memory, which matters most in deep searches with big positions.
- *Legal vs. pseudo-legal generation.* Legal generation costs more per position than pseudo-legal generation, but enables bulk counting. A search engine that prunes most moves before making them may prefer pseudo-legal moves plus a lazy legality check.
- *Per-pawn loop vs. set-wise pawn shifts.* Pawn moves are generated pawn by pawn for clarity. Shifting the whole pawn bitboard at once is faster but harder to read alongside pins.
- *En passant by make-and-test.* This is simple and always correct. The faster alternative special-cases the horizontal-pin situation.

## Architecture

```mermaid
flowchart LR
  CLI["main.rs (CLI: clock, stdout)"] --> FEN["fen.rs (parse / validate / print)"]
  CLI --> Perft["perft.rs (perft, divide)"]
  FEN --> Pos["position.rs (bitboards + mailbox, make_move)"]
  Perft --> Gen["movegen.rs (checkers, check mask, pins)"]
  Gen --> Pos
  Gen --> Att["attacks.rs (leaper tables, magic slider tables, between)"]
  Pos --> Att
  Pos --> Zob["zobrist.rs (hash keys)"]
  Att --> RNG["rng.rs (SplitMix64)"]
  Zob --> RNG
  Gen --> Moves["moves.rs (16-bit Move, MoveList)"]
```

## Build, run, and test

```bash
cargo build --release
cargo run --release -- show                                # start position
cargo run --release -- moves --moves e2e4 e7e5             # legal moves after 1.e4 e5
cargo run --release -- perft 5                             # 4,865,609
cargo run --release -- divide 3 "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1"
cargo run --release -- bench 6                             # verify + time the reference suite

cargo test                                   # 50 tests (perft to ~5M nodes per position)
cargo test --release -- --ignored            # every published depth, ~600M nodes
```

The test profile is built with `opt-level = 3`, so even the default `cargo test` walks millions of perft nodes in a few seconds.

## Project structure

```
src/
├── core/
│   ├── types.rs     # Color, PieceKind, Piece, Square
│   ├── bitboard.rs  # Bitboard newtype: set ops, iteration, debug grid
│   ├── attacks.rs   # const leaper tables, magic search, between-squares
│   ├── rng.rs       # SplitMix64 (injected into magic + Zobrist generation)
│   ├── zobrist.rs   # hash keys
│   ├── position.rs  # board state, attackers, make_move, status, UCI parsing
│   ├── fen.rs       # FEN parse/print with typed errors
│   ├── moves.rs     # 16-bit Move encoding, fixed-capacity MoveList
│   ├── movegen.rs   # strictly legal generator
│   ├── perft.rs     # perft with bulk counting, divide
│   └── suite.rs     # reference positions + published counts
├── lib.rs
└── main.rs          # `perft` CLI
tests/
├── attacks.rs       # magic vs. reference ray walker, seed independence
├── fen.rs           # round trips, every error variant
├── perft.rs         # published counts, colour-mirror property, divide
├── rules.rs         # pins, double check, en passant, castling, promotion, mate, + 13 edge-case perfts
└── zobrist.rs       # incremental == recomputed hash, transpositions
```

## Possible extensions

- Set-wise pawn generation and PEXT-based slider lookups, measured against the current `bench`
- Make/unmake with an undo stack, benchmarked against copy-make
- Staged move generation (captures first) for alpha-beta search, the basis of project 102 (Chess Engine Search)
- Chess960 castling rules
- A UCI protocol front end so GUIs like Cute Chess can drive it
- A small graphical board that reads `Position` and highlights the legal targets of a clicked piece
