//! Pure chess logic: no I/O, no clocks, no global mutable state beyond
//! lazily built, read-only lookup tables.

pub mod attacks;
pub mod bitboard;
pub mod movegen;
pub mod moves;
pub mod perft;
pub mod position;
pub mod rng;
pub mod suite;
pub mod types;
pub mod zobrist;

mod fen;

pub use bitboard::Bitboard;
pub use fen::{FenError, START_FEN};
pub use movegen::legal_moves;
pub use moves::{Move, MoveList, MoveParseError};
pub use perft::{divide, perft};
pub use position::{CastlingRights, GameStatus, Position};
pub use types::{Color, Piece, PieceKind, Square};
