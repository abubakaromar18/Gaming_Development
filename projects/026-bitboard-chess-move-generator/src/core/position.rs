//! Board state and move application.
//!
//! The position keeps two redundant views of the board:
//!
//! * **Bitboards** (`by_kind`, `by_color`) for set-wise attack and move
//!   generation.
//! * A **mailbox** (`board[64]`) to answer "what is on e4?" in O(1), which
//!   make-move needs for captures.
//!
//! `make_move` is *copy-make*: it returns a new `Position` and never mutates
//! the original, so there is no undo stack to keep in sync. A `Position` is
//! ~200 bytes of plain data, which a modern CPU copies about as fast as it
//! would replay an unmake.

use std::fmt;

use super::attacks::{bishop_attacks, king_attacks, knight_attacks, pawn_attacks, rook_attacks};
use super::bitboard::Bitboard;
use super::movegen::legal_moves;
use super::moves::{Move, MoveParseError};
use super::types::{Color, Piece, PieceKind, Square};
use super::zobrist;

/// The four castling rights as bit flags.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash, Default)]
pub struct CastlingRights(u8);

impl CastlingRights {
    pub const WHITE_KING: u8 = 1;
    pub const WHITE_QUEEN: u8 = 2;
    pub const BLACK_KING: u8 = 4;
    pub const BLACK_QUEEN: u8 = 8;
    pub const NONE: CastlingRights = CastlingRights(0);
    pub const ALL: CastlingRights = CastlingRights(15);

    pub const fn from_bits(bits: u8) -> CastlingRights {
        CastlingRights(bits & 15)
    }

    pub const fn bits(self) -> u8 {
        self.0
    }

    pub const fn has(self, flag: u8) -> bool {
        self.0 & flag != 0
    }

    pub fn king_side(color: Color) -> u8 {
        match color {
            Color::White => Self::WHITE_KING,
            Color::Black => Self::BLACK_KING,
        }
    }

    pub fn queen_side(color: Color) -> u8 {
        match color {
            Color::White => Self::WHITE_QUEEN,
            Color::Black => Self::BLACK_QUEEN,
        }
    }

    /// Rights lost when a piece moves from or to `sq`. Moving a king or rook
    /// off its home square, or capturing a rook on it, revokes the right.
    fn revoked_by(sq: Square) -> u8 {
        match sq.index() {
            0 => Self::WHITE_QUEEN,
            7 => Self::WHITE_KING,
            4 => Self::WHITE_KING | Self::WHITE_QUEEN,
            56 => Self::BLACK_QUEEN,
            63 => Self::BLACK_KING,
            60 => Self::BLACK_KING | Self::BLACK_QUEEN,
            _ => 0,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum GameStatus {
    Ongoing,
    Checkmate,
    Stalemate,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Position {
    pub(super) by_kind: [Bitboard; 6],
    pub(super) by_color: [Bitboard; 2],
    pub(super) board: [Option<Piece>; 64],
    pub(super) side_to_move: Color,
    pub(super) castling: CastlingRights,
    pub(super) en_passant: Option<Square>,
    pub(super) halfmove_clock: u16,
    pub(super) fullmove_number: u16,
    pub(super) hash: u64,
}

impl Position {
    /// An empty board with White to move. Used by the FEN parser.
    pub(super) fn empty() -> Position {
        Position {
            by_kind: [Bitboard::EMPTY; 6],
            by_color: [Bitboard::EMPTY; 2],
            board: [None; 64],
            side_to_move: Color::White,
            castling: CastlingRights::NONE,
            en_passant: None,
            halfmove_clock: 0,
            fullmove_number: 1,
            hash: 0,
        }
    }

    /// The standard initial position.
    pub fn startpos() -> Position {
        Position::from_fen(super::fen::START_FEN).expect("start FEN is valid")
    }

    // ---- queries -------------------------------------------------------

    #[inline]
    pub fn side_to_move(&self) -> Color {
        self.side_to_move
    }

    #[inline]
    pub fn castling(&self) -> CastlingRights {
        self.castling
    }

    #[inline]
    pub fn en_passant(&self) -> Option<Square> {
        self.en_passant
    }

    #[inline]
    pub fn halfmove_clock(&self) -> u16 {
        self.halfmove_clock
    }

    #[inline]
    pub fn fullmove_number(&self) -> u16 {
        self.fullmove_number
    }

    /// Incrementally maintained Zobrist hash.
    #[inline]
    pub fn hash(&self) -> u64 {
        self.hash
    }

    #[inline]
    pub fn piece_at(&self, sq: Square) -> Option<Piece> {
        self.board[sq.index()]
    }

    #[inline]
    pub fn pieces(&self, color: Color, kind: PieceKind) -> Bitboard {
        self.by_kind[kind.index()] & self.by_color[color.index()]
    }

    #[inline]
    pub fn occupied_by(&self, color: Color) -> Bitboard {
        self.by_color[color.index()]
    }

    #[inline]
    pub fn occupied(&self) -> Bitboard {
        self.by_color[0] | self.by_color[1]
    }

    #[inline]
    pub fn king_square(&self, color: Color) -> Square {
        self.pieces(color, PieceKind::King)
            .lsb()
            .expect("a validated position always has both kings")
    }

    /// Pieces of colour `by` that attack `sq`, given board occupancy
    /// `occupied`. Taking occupancy as a parameter lets the move generator
    /// ask "would this square be attacked if the king weren't in the way?".
    ///
    /// The trick for pawns and leapers is symmetry: a white pawn on X
    /// attacks `sq` exactly when a *black* pawn on `sq` would attack X.
    pub fn attackers(&self, sq: Square, by: Color, occupied: Bitboard) -> Bitboard {
        let queens = self.by_kind[PieceKind::Queen.index()];
        let diagonal = self.by_kind[PieceKind::Bishop.index()] | queens;
        let straight = self.by_kind[PieceKind::Rook.index()] | queens;
        let attackers = (pawn_attacks(by.flip(), sq) & self.by_kind[PieceKind::Pawn.index()])
            | (knight_attacks(sq) & self.by_kind[PieceKind::Knight.index()])
            | (king_attacks(sq) & self.by_kind[PieceKind::King.index()])
            | (bishop_attacks(sq, occupied) & diagonal)
            | (rook_attacks(sq, occupied) & straight);
        attackers & self.occupied_by(by)
    }

    #[inline]
    pub fn is_attacked(&self, sq: Square, by: Color) -> bool {
        self.attackers(sq, by, self.occupied()).any()
    }

    /// Is the side to move in check?
    pub fn in_check(&self) -> bool {
        let us = self.side_to_move;
        self.is_attacked(self.king_square(us), us.flip())
    }

    pub fn status(&self) -> GameStatus {
        if !legal_moves(self).is_empty() {
            GameStatus::Ongoing
        } else if self.in_check() {
            GameStatus::Checkmate
        } else {
            GameStatus::Stalemate
        }
    }

    /// Resolve UCI text (`e2e4`, `a7a8q`) to the matching legal move.
    pub fn parse_uci_move(&self, text: &str) -> Result<Move, MoveParseError> {
        let well_formed = matches!(text.len(), 4 | 5)
            && Square::parse(&text[..2]).is_some()
            && Square::parse(&text[2..4]).is_some()
            && text[4..].chars().all(|c| "nbrq".contains(c));
        if !well_formed {
            return Err(MoveParseError::Malformed(text.to_string()));
        }
        legal_moves(self)
            .iter()
            .copied()
            .find(|m| m.to_string() == text)
            .ok_or_else(|| MoveParseError::Illegal(text.to_string()))
    }

    /// Apply a sequence of UCI moves, stopping at the first bad one.
    pub fn play_uci(&self, moves: &[&str]) -> Result<Position, MoveParseError> {
        moves.iter().try_fold(*self, |pos, text| {
            Ok(pos.make_move(pos.parse_uci_move(text)?))
        })
    }

    /// Recompute the Zobrist hash from scratch. `make_move` keeps it updated
    /// incrementally; this is the slow reference used by tests and the FEN
    /// parser.
    pub fn compute_hash(&self) -> u64 {
        let keys = zobrist::keys();
        let mut hash = keys.side(self.side_to_move)
            ^ keys.castling(self.castling.bits())
            ^ keys.en_passant(self.en_passant);
        for (i, piece) in self.board.iter().enumerate() {
            if let Some(p) = piece {
                hash ^= keys.piece(*p, Square::from_index(i as u8));
            }
        }
        hash
    }

    // ---- mutation (private: positions only change via make_move) -------

    #[inline]
    pub(super) fn put_piece(&mut self, sq: Square, piece: Piece) {
        let bit = Bitboard::from_square(sq);
        self.by_kind[piece.kind.index()] |= bit;
        self.by_color[piece.color.index()] |= bit;
        self.board[sq.index()] = Some(piece);
        self.hash ^= zobrist::keys().piece(piece, sq);
    }

    #[inline]
    fn remove_piece(&mut self, sq: Square) -> Piece {
        let piece = self.board[sq.index()].expect("remove_piece on an empty square");
        let bit = Bitboard::from_square(sq);
        self.by_kind[piece.kind.index()] ^= bit;
        self.by_color[piece.color.index()] ^= bit;
        self.board[sq.index()] = None;
        self.hash ^= zobrist::keys().piece(piece, sq);
        piece
    }

    /// Return the position after `mv`. `mv` must come from
    /// [`legal_moves`] for this position; anything else is a logic error.
    pub fn make_move(&self, mv: Move) -> Position {
        let keys = zobrist::keys();
        let mut next = *self;
        let us = self.side_to_move;
        let (from, to) = (mv.from(), mv.to());

        // XOR out the old castling / en-passant state; XOR in the new below.
        next.hash ^= keys.castling(self.castling.bits()) ^ keys.en_passant(self.en_passant);
        next.en_passant = None;
        next.halfmove_clock += 1;

        if mv.is_en_passant() {
            // The captured pawn sits beside the mover, not on the target.
            next.remove_piece(Square::new(to.file(), from.rank()));
        } else if mv.is_capture() {
            next.remove_piece(to);
        }

        let moving = next.remove_piece(from);
        let placed = mv.promotion_kind().map_or(moving, |k| Piece::new(us, k));
        next.put_piece(to, placed);

        if mv.is_castle() {
            let rank = from.rank();
            let (rook_from, rook_to) = if mv.flag() == Move::KING_CASTLE {
                (Square::new(7, rank), Square::new(5, rank))
            } else {
                (Square::new(0, rank), Square::new(3, rank))
            };
            let rook = next.remove_piece(rook_from);
            next.put_piece(rook_to, rook);
        }

        if moving.kind == PieceKind::Pawn || mv.is_capture() {
            next.halfmove_clock = 0;
        }
        if mv.is_double_push() {
            next.en_passant = Some(Square::new(from.file(), (from.rank() + to.rank()) / 2));
        }

        let revoked = CastlingRights::revoked_by(from) | CastlingRights::revoked_by(to);
        next.castling = CastlingRights::from_bits(self.castling.bits() & !revoked);
        next.hash ^= keys.castling(next.castling.bits()) ^ keys.en_passant(next.en_passant);

        if us == Color::Black {
            next.fullmove_number += 1;
        }
        next.side_to_move = us.flip();
        next.hash ^= keys.side(Color::Black);
        next
    }
}

/// ASCII diagram, rank 8 at the top, followed by the FEN.
impl fmt::Display for Position {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        writeln!(f, "  +-----------------+")?;
        for rank in (0..8).rev() {
            write!(f, "{} |", rank + 1)?;
            for file in 0..8 {
                let c = self
                    .piece_at(Square::new(file, rank))
                    .map_or('.', Piece::fen_char);
                write!(f, " {c}")?;
            }
            writeln!(f, " |")?;
        }
        writeln!(f, "  +-----------------+")?;
        writeln!(f, "    a b c d e f g h")?;
        write!(f, "{}", self.to_fen())
    }
}

impl fmt::Debug for Position {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Position({})", self.to_fen())
    }
}
