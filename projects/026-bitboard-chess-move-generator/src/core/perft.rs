//! Perft ("performance test"): count the leaf nodes of the legal move tree
//! to a fixed depth. Published perft numbers for standard positions are the
//! accepted correctness test for chess move generators — a single missing
//! or extra move anywhere in the tree changes the total.
//!
//! **Bulk counting:** at depth 1 the answer is just the length of the legal
//! move list, so the last ply is never made. Because the generator is
//! strictly legal, this is exact (a pseudo-legal generator can't do it).

use super::movegen::legal_moves;
use super::moves::Move;
use super::position::Position;

pub fn perft(pos: &Position, depth: u32) -> u64 {
    if depth == 0 {
        return 1;
    }
    let moves = legal_moves(pos);
    if depth == 1 {
        return moves.len() as u64;
    }
    moves
        .iter()
        .map(|&m| perft(&pos.make_move(m), depth - 1))
        .sum()
}

/// Per-root-move perft, sorted by UCI text. Comparing a divide against a
/// known-good engine pinpoints which branch of the tree is wrong.
pub fn divide(pos: &Position, depth: u32) -> Vec<(Move, u64)> {
    assert!(depth >= 1, "divide needs depth >= 1");
    let mut out: Vec<(Move, u64)> = legal_moves(pos)
        .iter()
        .map(|&m| (m, perft(&pos.make_move(m), depth - 1)))
        .collect();
    out.sort_by_key(|(m, _)| m.to_string());
    out
}
