//! The incrementally updated hash must always equal a from-scratch hash.

mod common;

use bitboard_chess::core::suite::PERFT_SUITE;
use bitboard_chess::{legal_moves, Position};
use common::pos;

/// Walk the whole tree to `depth`, checking every node.
fn walk(p: &Position, depth: u32, visited: &mut u64) {
    assert_eq!(p.hash(), p.compute_hash(), "hash drift at {}", p.to_fen());
    assert_eq!(
        Position::from_fen(&p.to_fen()).unwrap(),
        *p,
        "FEN round trip at {}",
        p.to_fen()
    );
    *visited += 1;
    if depth == 0 {
        return;
    }
    for &m in &legal_moves(p) {
        walk(&p.make_move(m), depth - 1, visited);
    }
}

#[test]
fn incremental_hash_matches_recomputed_hash_everywhere() {
    for case in &PERFT_SUITE {
        let mut visited = 0;
        walk(&pos(case.fen), 3, &mut visited);
        assert!(visited > 100, "{} only visited {visited} nodes", case.name);
    }
}

#[test]
fn transpositions_share_a_hash() {
    let start = Position::startpos();
    let a = start.play_uci(&["g1f3", "g8f6", "b1c3", "b8c6"]).unwrap();
    let b = start.play_uci(&["b1c3", "b8c6", "g1f3", "g8f6"]).unwrap();
    assert_eq!(a.hash(), b.hash());
    let back = start.play_uci(&["g1f3", "g8f6", "f3g1", "f6g8"]).unwrap();
    assert_eq!(
        back.hash(),
        start.hash(),
        "move counters are not part of the hash"
    );
}

#[test]
fn side_to_move_castling_and_en_passant_change_the_hash() {
    let base = pos("r3k2r/8/8/8/4Pp2/8/8/R3K2R b KQkq e3 0 1");
    let variants = [
        "r3k2r/8/8/8/4Pp2/8/8/R3K2R w KQkq - 0 1",
        "r3k2r/8/8/8/4Pp2/8/8/R3K2R b Kkq e3 0 1",
        "r3k2r/8/8/8/4Pp2/8/8/R3K2R b KQkq - 0 1",
    ];
    for fen in variants {
        assert_ne!(pos(fen).hash(), base.hash(), "{fen}");
    }
}
