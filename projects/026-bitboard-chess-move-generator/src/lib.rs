//! Bitboard chess move generator.
//!
//! Everything lives in [`core`]: board representation, magic-bitboard attack
//! tables, FEN, a strictly *legal* move generator and perft. The `perft`
//! binary in `src/main.rs` is a thin command-line shell around it.

pub mod core;

pub use crate::core::{
    divide, legal_moves, perft, Bitboard, CastlingRights, Color, FenError, GameStatus, Move,
    MoveList, MoveParseError, Piece, PieceKind, Position, Square, START_FEN,
};
