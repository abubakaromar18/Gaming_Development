//! Attack lookup tables.
//!
//! *Leapers* (knight, king, pawn captures) never get blocked, so their
//! attacks are one table lookup computed at compile time.
//!
//! *Sliders* (bishop, rook, queen) stop at the first blocker in each
//! direction, so their attacks depend on the occupancy along their rays.
//! **Magic bitboards** turn that into a single lookup too:
//!
//! 1. Mask the board down to the *relevant* occupancy for the square (the
//!    ray squares, minus the board edge, since an edge blocker never changes
//!    the result).
//! 2. Multiply by a per-square "magic" constant and keep the top `n` bits.
//!    A good magic maps every possible relevant occupancy to an index where
//!    it never collides with an occupancy that has *different* attacks.
//! 3. Index a precomputed table with that number.
//!
//! The magics are found at start-up by trial and error with a seeded RNG
//! (a few milliseconds), which keeps the source free of opaque constant
//! dumps and lets tests regenerate and cross-check the tables.

use std::sync::OnceLock;

use super::bitboard::Bitboard;
use super::rng::SplitMix64;
use super::types::{Color, Square};

/// Seed for the shipped tables. Any seed works; this one is just fixed.
pub const MAGIC_SEED: u64 = 0x00C0_FFEE_C4E5_5000;

pub const ROOK_DIRECTIONS: [(i8, i8); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
pub const BISHOP_DIRECTIONS: [(i8, i8); 4] = [(1, 1), (1, -1), (-1, 1), (-1, -1)];

const fn leaper_table(deltas: &[(i8, i8)]) -> [Bitboard; 64] {
    let mut table = [Bitboard::EMPTY; 64];
    let mut sq = 0;
    while sq < 64 {
        let (file, rank) = ((sq % 8) as i8, (sq / 8) as i8);
        let mut bits = 0u64;
        let mut i = 0;
        while i < deltas.len() {
            let (f, r) = (file + deltas[i].0, rank + deltas[i].1);
            if f >= 0 && f < 8 && r >= 0 && r < 8 {
                bits |= 1u64 << (r * 8 + f) as u32;
            }
            i += 1;
        }
        table[sq] = Bitboard(bits);
        sq += 1;
    }
    table
}

static KNIGHT: [Bitboard; 64] = leaper_table(&[
    (1, 2),
    (2, 1),
    (2, -1),
    (1, -2),
    (-1, -2),
    (-2, -1),
    (-2, 1),
    (-1, 2),
]);
static KING: [Bitboard; 64] = leaper_table(&[
    (1, 0),
    (1, 1),
    (0, 1),
    (-1, 1),
    (-1, 0),
    (-1, -1),
    (0, -1),
    (1, -1),
]);
static PAWN: [[Bitboard; 64]; 2] = [
    leaper_table(&[(-1, 1), (1, 1)]),
    leaper_table(&[(-1, -1), (1, -1)]),
];

#[inline]
pub fn knight_attacks(sq: Square) -> Bitboard {
    KNIGHT[sq.index()]
}

#[inline]
pub fn king_attacks(sq: Square) -> Bitboard {
    KING[sq.index()]
}

/// Squares a pawn of `color` standing on `sq` attacks (captures toward).
#[inline]
pub fn pawn_attacks(color: Color, sq: Square) -> Bitboard {
    PAWN[color.index()][sq.index()]
}

#[inline]
pub fn bishop_attacks(sq: Square, occupied: Bitboard) -> Bitboard {
    tables().bishop.attacks(sq, occupied)
}

#[inline]
pub fn rook_attacks(sq: Square, occupied: Bitboard) -> Bitboard {
    tables().rook.attacks(sq, occupied)
}

#[inline]
pub fn queen_attacks(sq: Square, occupied: Bitboard) -> Bitboard {
    bishop_attacks(sq, occupied) | rook_attacks(sq, occupied)
}

/// Squares strictly between `a` and `b` when they share a rank, file or
/// diagonal; empty otherwise. Used for check blocking and pin rays.
#[inline]
pub fn between(a: Square, b: Square) -> Bitboard {
    tables().between[a.index()][b.index()]
}

/// Reference slider implementation: walk each ray square by square.
/// Slow, obviously correct, and the ground truth the magic tables are built
/// from and tested against.
pub fn slider_attacks_slow(sq: Square, occupied: Bitboard, directions: &[(i8, i8)]) -> Bitboard {
    let mut attacks = Bitboard::EMPTY;
    for &(df, dr) in directions {
        let (mut f, mut r) = (sq.file() as i8 + df, sq.rank() as i8 + dr);
        while (0..8).contains(&f) && (0..8).contains(&r) {
            let target = Square::new(f as u8, r as u8);
            attacks |= Bitboard::from_square(target);
            if occupied.contains(target) {
                break;
            }
            f += df;
            r += dr;
        }
    }
    attacks
}

/// Ray squares whose occupancy can change the attack set: every ray square
/// except the last one before the board edge.
pub fn relevant_mask(sq: Square, directions: &[(i8, i8)]) -> Bitboard {
    let mut mask = Bitboard::EMPTY;
    for &(df, dr) in directions {
        let (mut f, mut r) = (sq.file() as i8 + df, sq.rank() as i8 + dr);
        while (0..8).contains(&(f + df)) && (0..8).contains(&(r + dr)) {
            mask |= Bitboard::from_square(Square::new(f as u8, r as u8));
            f += df;
            r += dr;
        }
    }
    mask
}

/// One square's entry: `index = ((occ & mask) * magic) >> shift`.
#[derive(Clone, Copy, Debug)]
struct MagicEntry {
    mask: u64,
    magic: u64,
    shift: u32,
    offset: usize,
}

/// Magic lookup for one slider type (all 64 squares share one flat table).
#[derive(Debug)]
pub struct SliderTable {
    entries: [MagicEntry; 64],
    attacks: Vec<Bitboard>,
}

impl SliderTable {
    /// Find a magic for every square and fill the attack table.
    pub fn generate(directions: &[(i8, i8)], rng: &mut SplitMix64) -> SliderTable {
        let mut attacks = Vec::new();
        let mut entries = [MagicEntry {
            mask: 0,
            magic: 0,
            shift: 0,
            offset: 0,
        }; 64];
        for (i, entry) in entries.iter_mut().enumerate() {
            let sq = Square::from_index(i as u8);
            let (magic, mask, shift, table) = find_magic(sq, directions, rng);
            *entry = MagicEntry {
                mask,
                magic,
                shift,
                offset: attacks.len(),
            };
            attacks.extend(table);
        }
        SliderTable { entries, attacks }
    }

    #[inline]
    pub fn attacks(&self, sq: Square, occupied: Bitboard) -> Bitboard {
        let e = &self.entries[sq.index()];
        let index = ((occupied.0 & e.mask).wrapping_mul(e.magic) >> e.shift) as usize;
        self.attacks[e.offset + index]
    }

    /// Total number of table slots, for reporting memory use.
    pub fn len(&self) -> usize {
        self.attacks.len()
    }

    pub fn is_empty(&self) -> bool {
        self.attacks.is_empty()
    }
}

/// Trial-and-error magic search for one square.
///
/// Enumerates every subset of the relevant mask (Carry-Rippler trick:
/// `next = (sub - mask) & mask`), then tries sparse random multipliers until
/// one maps all subsets without a *destructive* collision. Two occupancies
/// that share an index are fine as long as their attack sets are equal.
fn find_magic(
    sq: Square,
    directions: &[(i8, i8)],
    rng: &mut SplitMix64,
) -> (u64, u64, u32, Vec<Bitboard>) {
    let mask = relevant_mask(sq, directions).0;
    let bits = mask.count_ones();
    let size = 1usize << bits;
    let shift = 64 - bits;

    let mut occupancies = Vec::with_capacity(size);
    let mut reference = Vec::with_capacity(size);
    let mut subset = 0u64;
    loop {
        occupancies.push(subset);
        reference.push(slider_attacks_slow(sq, Bitboard(subset), directions));
        subset = subset.wrapping_sub(mask) & mask;
        if subset == 0 {
            break;
        }
    }

    let mut table = vec![Bitboard::EMPTY; size];
    // `epoch[i] == attempt` means slot `i` was written during this attempt;
    // it avoids clearing the whole table between candidates.
    let mut epoch = vec![0u32; size];
    let mut attempt = 0u32;
    loop {
        let magic = rng.sparse_u64();
        // Cheap filter: the top byte of mask*magic must be well mixed.
        if (mask.wrapping_mul(magic) >> 56).count_ones() < 6 {
            continue;
        }
        attempt += 1;
        let collision_free = occupancies.iter().zip(&reference).all(|(&occ, &att)| {
            let index = (occ.wrapping_mul(magic) >> shift) as usize;
            if epoch[index] != attempt {
                epoch[index] = attempt;
                table[index] = att;
                true
            } else {
                table[index] == att
            }
        });
        if collision_free {
            return (magic, mask, shift, table);
        }
    }
}

/// Every slider and geometry table, built once on first use.
#[derive(Debug)]
pub struct AttackTables {
    pub bishop: SliderTable,
    pub rook: SliderTable,
    between: Box<[[Bitboard; 64]; 64]>,
}

impl AttackTables {
    pub fn generate(rng: &mut SplitMix64) -> AttackTables {
        let bishop = SliderTable::generate(&BISHOP_DIRECTIONS, rng);
        let rook = SliderTable::generate(&ROOK_DIRECTIONS, rng);
        AttackTables {
            bishop,
            rook,
            between: build_between(),
        }
    }
}

fn build_between() -> Box<[[Bitboard; 64]; 64]> {
    let mut table = Box::new([[Bitboard::EMPTY; 64]; 64]);
    for a in 0..64u8 {
        let from = Square::from_index(a);
        for &(df, dr) in ROOK_DIRECTIONS.iter().chain(&BISHOP_DIRECTIONS) {
            let mut ray = Bitboard::EMPTY;
            let (mut f, mut r) = (from.file() as i8 + df, from.rank() as i8 + dr);
            while (0..8).contains(&f) && (0..8).contains(&r) {
                let to = Square::new(f as u8, r as u8);
                table[a as usize][to.index()] = ray;
                ray |= Bitboard::from_square(to);
                f += df;
                r += dr;
            }
        }
    }
    table
}

static TABLES: OnceLock<AttackTables> = OnceLock::new();

/// The process-wide tables, generated from [`MAGIC_SEED`] on first access.
pub fn tables() -> &'static AttackTables {
    TABLES.get_or_init(|| AttackTables::generate(&mut SplitMix64::new(MAGIC_SEED)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sq(s: &str) -> Square {
        Square::parse(s).unwrap()
    }

    #[test]
    fn leaper_counts() {
        assert_eq!(knight_attacks(sq("a1")).count(), 2);
        assert_eq!(knight_attacks(sq("d4")).count(), 8);
        assert_eq!(king_attacks(sq("h8")).count(), 3);
        assert_eq!(king_attacks(sq("e4")).count(), 8);
        assert_eq!(
            pawn_attacks(Color::White, sq("a2")),
            Bitboard::from_square(sq("b3"))
        );
        assert_eq!(pawn_attacks(Color::Black, sq("e7")).count(), 2);
        assert!(pawn_attacks(Color::White, sq("e8")).is_empty());
    }

    #[test]
    fn relevant_mask_sizes_match_known_values() {
        assert_eq!(relevant_mask(sq("a1"), &ROOK_DIRECTIONS).count(), 12);
        assert_eq!(relevant_mask(sq("e4"), &ROOK_DIRECTIONS).count(), 10);
        assert_eq!(relevant_mask(sq("a1"), &BISHOP_DIRECTIONS).count(), 6);
        assert_eq!(relevant_mask(sq("e4"), &BISHOP_DIRECTIONS).count(), 9);
    }

    #[test]
    fn table_sizes_are_the_sum_of_two_to_the_mask_bits() {
        let t = tables();
        assert_eq!(t.rook.len(), 102_400);
        assert_eq!(t.bishop.len(), 5_248);
    }

    #[test]
    fn between_is_symmetric_and_empty_off_line() {
        assert_eq!(between(sq("a1"), sq("a4")).count(), 2);
        assert_eq!(between(sq("a1"), sq("h8")).count(), 6);
        assert_eq!(between(sq("h8"), sq("a1")), between(sq("a1"), sq("h8")));
        assert!(between(sq("a1"), sq("b3")).is_empty());
        assert!(between(sq("e4"), sq("e5")).is_empty());
    }
}
