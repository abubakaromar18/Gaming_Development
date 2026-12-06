//! Zobrist hashing: a position's hash is the XOR of one random key per
//! feature (each piece on each square, side to move, castling rights,
//! en-passant file). Because XOR is its own inverse, making a move updates
//! the hash in O(1) by XOR-ing out what left and XOR-ing in what arrived.
//! Engines use it for transposition tables and repetition detection; here it
//! also doubles as a consistency check on `make_move`.

use std::sync::OnceLock;

use super::rng::SplitMix64;
use super::types::{Color, Piece, Square};

pub const ZOBRIST_SEED: u64 = 0x2026_1206_0000_0026;

#[derive(Debug)]
pub struct ZobristKeys {
    pieces: [[[u64; 64]; 6]; 2],
    black_to_move: u64,
    castling: [u64; 16],
    en_passant_file: [u64; 8],
}

impl ZobristKeys {
    pub fn generate(rng: &mut SplitMix64) -> ZobristKeys {
        let mut keys = ZobristKeys {
            pieces: [[[0; 64]; 6]; 2],
            black_to_move: rng.next_u64(),
            castling: [0; 16],
            en_passant_file: [0; 8],
        };
        keys.pieces
            .iter_mut()
            .flatten()
            .flatten()
            .for_each(|k| *k = rng.next_u64());
        keys.castling.iter_mut().for_each(|k| *k = rng.next_u64());
        keys.en_passant_file
            .iter_mut()
            .for_each(|k| *k = rng.next_u64());
        keys
    }

    #[inline]
    pub fn piece(&self, piece: Piece, sq: Square) -> u64 {
        self.pieces[piece.color.index()][piece.kind.index()][sq.index()]
    }

    #[inline]
    pub fn side(&self, side: Color) -> u64 {
        match side {
            Color::White => 0,
            Color::Black => self.black_to_move,
        }
    }

    /// Indexed by the 4-bit castling-rights mask, so a rights change costs
    /// one XOR pair regardless of how many rights were lost.
    #[inline]
    pub fn castling(&self, rights_bits: u8) -> u64 {
        self.castling[rights_bits as usize & 15]
    }

    #[inline]
    pub fn en_passant(&self, sq: Option<Square>) -> u64 {
        sq.map_or(0, |s| self.en_passant_file[s.file() as usize])
    }
}

static KEYS: OnceLock<ZobristKeys> = OnceLock::new();

pub fn keys() -> &'static ZobristKeys {
    KEYS.get_or_init(|| ZobristKeys::generate(&mut SplitMix64::new(ZOBRIST_SEED)))
}
