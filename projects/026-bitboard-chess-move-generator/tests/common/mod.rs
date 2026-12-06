#![allow(dead_code)] // each test crate uses a different subset of helpers

use bitboard_chess::{legal_moves, Position, Square};

pub fn pos(fen: &str) -> Position {
    Position::from_fen(fen).unwrap_or_else(|e| panic!("bad test FEN '{fen}': {e}"))
}

pub fn sq(name: &str) -> Square {
    Square::parse(name).unwrap()
}

/// Sorted UCI strings of every legal move.
pub fn uci_moves(p: &Position) -> Vec<String> {
    let mut v: Vec<String> = legal_moves(p).iter().map(|m| m.to_string()).collect();
    v.sort();
    v
}

/// Legal moves starting on `from`, as sorted UCI strings.
pub fn moves_from(p: &Position, from: &str) -> Vec<String> {
    uci_moves(p)
        .into_iter()
        .filter(|m| m.starts_with(from))
        .collect()
}

/// Colour-flip a FEN: mirror ranks, swap piece colours, side to move,
/// castling rights and the en-passant rank. Chess is symmetric under this
/// transform, so perft must not change.
pub fn mirror_fen(fen: &str) -> String {
    let f: Vec<&str> = fen.split_whitespace().collect();
    let swap = |s: &str| -> String {
        s.chars()
            .map(|c| {
                if c.is_ascii_uppercase() {
                    c.to_ascii_lowercase()
                } else {
                    c.to_ascii_uppercase()
                }
            })
            .collect()
    };
    let board: Vec<String> = f[0].split('/').rev().map(swap).collect();
    let side = if f[1] == "w" { "b" } else { "w" };
    let castling = if f[2] == "-" {
        "-".to_string()
    } else {
        let s = swap(f[2]);
        let mut chars: Vec<char> = s.chars().collect();
        chars.sort_by_key(|c| "KQkq".find(*c));
        chars.into_iter().collect()
    };
    let ep = if f[3] == "-" {
        "-".to_string()
    } else {
        let rank = f[3].as_bytes()[1];
        format!("{}{}", &f[3][..1], (b'9' - rank + b'0') as char)
    };
    let mut out = format!("{} {side} {castling} {ep}", board.join("/"));
    for rest in &f[4..] {
        out.push(' ');
        out.push_str(rest);
    }
    out
}
