//! Compact move encoding and a fixed-capacity move list.
//!
//! A move packs into 16 bits: 6 bits `from`, 6 bits `to`, 4 bits of flags.
//! The flag layout follows the common "from-to-flags" scheme:
//!
//! | flag | meaning            | flag | meaning                  |
//! |------|--------------------|------|--------------------------|
//! | 0    | quiet              | 8–11 | promotion (N, B, R, Q)   |
//! | 1    | double pawn push   | 12–15| capture-promotion        |
//! | 2    | king-side castle   |      |                          |
//! | 3    | queen-side castle  |      |                          |
//! | 4    | capture            |      |                          |
//! | 5    | en-passant capture |      |                          |
//!
//! Bit 2 (value 4) of the flag means "capture", bit 3 (value 8) "promotion".

use std::fmt;

use super::types::{PieceKind, Square};

#[derive(Clone, Copy, PartialEq, Eq, Hash, Default)]
pub struct Move(u16);

impl Move {
    pub const QUIET: u8 = 0;
    pub const DOUBLE_PUSH: u8 = 1;
    pub const KING_CASTLE: u8 = 2;
    pub const QUEEN_CASTLE: u8 = 3;
    pub const CAPTURE: u8 = 4;
    pub const EN_PASSANT: u8 = 5;
    const PROMOTION_BIT: u8 = 8;
    const CAPTURE_BIT: u8 = 4;

    #[inline]
    pub const fn new(from: Square, to: Square, flag: u8) -> Move {
        Move(from.index() as u16 | (to.index() as u16) << 6 | (flag as u16) << 12)
    }

    /// A promotion to `kind` (knight, bishop, rook or queen).
    #[inline]
    pub fn promotion(from: Square, to: Square, kind: PieceKind, capture: bool) -> Move {
        let piece_bits = match kind {
            PieceKind::Knight => 0,
            PieceKind::Bishop => 1,
            PieceKind::Rook => 2,
            PieceKind::Queen => 3,
            PieceKind::Pawn | PieceKind::King => panic!("cannot promote to {kind:?}"),
        };
        let capture_bits = if capture { Self::CAPTURE_BIT } else { 0 };
        Move::new(from, to, Self::PROMOTION_BIT | capture_bits | piece_bits)
    }

    #[inline]
    pub const fn from(self) -> Square {
        Square::from_index((self.0 & 0x3F) as u8)
    }

    #[inline]
    pub const fn to(self) -> Square {
        Square::from_index(((self.0 >> 6) & 0x3F) as u8)
    }

    #[inline]
    pub const fn flag(self) -> u8 {
        (self.0 >> 12) as u8
    }

    #[inline]
    pub const fn is_capture(self) -> bool {
        self.flag() & Self::CAPTURE_BIT != 0
    }

    #[inline]
    pub const fn is_en_passant(self) -> bool {
        self.flag() == Self::EN_PASSANT
    }

    #[inline]
    pub const fn is_castle(self) -> bool {
        matches!(self.flag(), Self::KING_CASTLE | Self::QUEEN_CASTLE)
    }

    #[inline]
    pub const fn is_double_push(self) -> bool {
        self.flag() == Self::DOUBLE_PUSH
    }

    #[inline]
    pub const fn promotion_kind(self) -> Option<PieceKind> {
        if self.flag() & Self::PROMOTION_BIT == 0 {
            return None;
        }
        Some(match self.flag() & 3 {
            0 => PieceKind::Knight,
            1 => PieceKind::Bishop,
            2 => PieceKind::Rook,
            _ => PieceKind::Queen,
        })
    }
}

/// UCI long algebraic notation: `e2e4`, `e1g1`, `e7e8q`.
impl fmt::Display for Move {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}{}", self.from(), self.to())?;
        if let Some(kind) = self.promotion_kind() {
            write!(f, "{}", kind.letter())?;
        }
        Ok(())
    }
}

impl fmt::Debug for Move {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Move({self}, flag={})", self.flag())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MoveParseError {
    /// The text is not of the form `e2e4` / `e7e8q`.
    Malformed(String),
    /// Well formed, but not a legal move in this position.
    Illegal(String),
}

impl fmt::Display for MoveParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            MoveParseError::Malformed(s) => write!(f, "'{s}' is not UCI move notation"),
            MoveParseError::Illegal(s) => write!(f, "'{s}' is not legal in this position"),
        }
    }
}

impl std::error::Error for MoveParseError {}

/// The most legal moves any reachable chess position has is 218, so a
/// 256-slot array never overflows and needs no heap allocation.
pub const MAX_MOVES: usize = 256;

#[derive(Clone)]
pub struct MoveList {
    moves: [Move; MAX_MOVES],
    len: usize,
}

impl MoveList {
    pub fn new() -> MoveList {
        MoveList {
            moves: [Move::default(); MAX_MOVES],
            len: 0,
        }
    }

    #[inline]
    pub fn push(&mut self, mv: Move) {
        self.moves[self.len] = mv;
        self.len += 1;
    }

    #[inline]
    pub fn len(&self) -> usize {
        self.len
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub fn as_slice(&self) -> &[Move] {
        &self.moves[..self.len]
    }

    pub fn iter(&self) -> std::slice::Iter<'_, Move> {
        self.as_slice().iter()
    }

    pub fn contains(&self, mv: Move) -> bool {
        self.as_slice().contains(&mv)
    }
}

impl Default for MoveList {
    fn default() -> Self {
        MoveList::new()
    }
}

impl fmt::Debug for MoveList {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_list()
            .entries(self.iter().map(|m| m.to_string()))
            .finish()
    }
}

impl<'a> IntoIterator for &'a MoveList {
    type Item = &'a Move;
    type IntoIter = std::slice::Iter<'a, Move>;
    fn into_iter(self) -> Self::IntoIter {
        self.iter()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sq(s: &str) -> Square {
        Square::parse(s).unwrap()
    }

    #[test]
    fn packs_and_unpacks_fields() {
        let m = Move::new(sq("e2"), sq("e4"), Move::DOUBLE_PUSH);
        assert_eq!((m.from(), m.to()), (sq("e2"), sq("e4")));
        assert!(m.is_double_push() && !m.is_capture() && !m.is_castle());
        assert_eq!(m.promotion_kind(), None);
        assert_eq!(m.to_string(), "e2e4");
    }

    #[test]
    fn promotion_round_trip() {
        for kind in PieceKind::PROMOTIONS {
            for capture in [false, true] {
                let m = Move::promotion(sq("b7"), sq("a8"), kind, capture);
                assert_eq!(m.promotion_kind(), Some(kind));
                assert_eq!(m.is_capture(), capture);
                assert_eq!(m.to_string(), format!("b7a8{}", kind.letter()));
            }
        }
    }

    #[test]
    fn en_passant_counts_as_capture() {
        let m = Move::new(sq("e5"), sq("d6"), Move::EN_PASSANT);
        assert!(m.is_capture() && m.is_en_passant());
    }
}
