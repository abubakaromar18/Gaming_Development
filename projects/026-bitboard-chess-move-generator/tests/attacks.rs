//! Magic-bitboard tables versus the slow ray-walking reference.

use bitboard_chess::core::attacks::{
    bishop_attacks, rook_attacks, slider_attacks_slow, AttackTables, BISHOP_DIRECTIONS,
    ROOK_DIRECTIONS,
};
use bitboard_chess::core::rng::SplitMix64;
use bitboard_chess::{Bitboard, Square};

fn all_squares() -> impl Iterator<Item = Square> {
    (0..64).map(Square::from_index)
}

#[test]
fn shipped_tables_match_reference_on_random_occupancies() {
    let mut rng = SplitMix64::new(7);
    for _ in 0..2_000 {
        // Mix dense and sparse boards so both near and far blockers occur.
        let occ = Bitboard(if rng.next_u64() & 1 == 0 {
            rng.next_u64()
        } else {
            rng.sparse_u64()
        });
        for sq in all_squares() {
            assert_eq!(
                rook_attacks(sq, occ),
                slider_attacks_slow(sq, occ, &ROOK_DIRECTIONS)
            );
            assert_eq!(
                bishop_attacks(sq, occ),
                slider_attacks_slow(sq, occ, &BISHOP_DIRECTIONS)
            );
        }
    }
}

#[test]
fn tables_from_any_seed_give_identical_attacks() {
    // Magics differ per seed, but the attack sets they encode must not.
    let a = AttackTables::generate(&mut SplitMix64::new(1));
    let b = AttackTables::generate(&mut SplitMix64::new(0xDEAD_BEEF));
    let mut rng = SplitMix64::new(99);
    for _ in 0..500 {
        let occ = Bitboard(rng.next_u64());
        for sq in all_squares() {
            assert_eq!(a.rook.attacks(sq, occ), b.rook.attacks(sq, occ));
            assert_eq!(a.bishop.attacks(sq, occ), b.bishop.attacks(sq, occ));
        }
    }
}

#[test]
fn attacks_include_the_first_blocker_and_stop_there() {
    let e4 = Square::parse("e4").unwrap();
    let blockers = Bitboard::from_square(Square::parse("e6").unwrap())
        | Bitboard::from_square(Square::parse("g4").unwrap());
    let att = rook_attacks(e4, blockers);
    assert!(att.contains(Square::parse("e6").unwrap()));
    assert!(!att.contains(Square::parse("e7").unwrap()));
    assert!(att.contains(Square::parse("g4").unwrap()));
    assert!(!att.contains(Square::parse("h4").unwrap()));
    assert_eq!(rook_attacks(e4, Bitboard::EMPTY).count(), 14);
    assert_eq!(bishop_attacks(e4, Bitboard::EMPTY).count(), 13);
}

#[test]
fn edge_blockers_do_not_change_attacks() {
    // Pieces on the board edge are outside the relevant mask; the lookup
    // must ignore them yet still include the edge square itself.
    let a1 = Square::parse("a1").unwrap();
    let edges = Bitboard(0xFF00_0000_0000_0000) | Bitboard(0x8080_8080_8080_8080);
    assert_eq!(rook_attacks(a1, edges), rook_attacks(a1, Bitboard::EMPTY));
}
