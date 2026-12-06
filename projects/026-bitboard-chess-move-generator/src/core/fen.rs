//! Forsyth–Edwards Notation parsing and printing, with validation.
//!
//! Parsing rejects positions the move generator cannot reason about (no
//! king, pawns on the back rank, the side *not* to move already in check),
//! so the rest of the core can assume a well-formed board.

use std::fmt;

use super::bitboard::Bitboard;
use super::position::{CastlingRights, Position};
use super::types::{Color, Piece, PieceKind, Square};

pub const START_FEN: &str = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FenError {
    FieldCount(usize),
    RankCount(usize),
    BadRank { rank: u8, text: String },
    BadSideToMove(String),
    BadCastling(String),
    BadEnPassant(String),
    BadCounter(String),
    KingCount { color: Color, count: u32 },
    PawnOnBackRank,
    OpponentInCheck,
}

impl fmt::Display for FenError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            FenError::FieldCount(n) => write!(f, "expected 4 or 6 FEN fields, found {n}"),
            FenError::RankCount(n) => write!(f, "expected 8 ranks, found {n}"),
            FenError::BadRank { rank, text } => write!(f, "rank {rank} is invalid: '{text}'"),
            FenError::BadSideToMove(s) => write!(f, "side to move must be 'w' or 'b', got '{s}'"),
            FenError::BadCastling(s) => write!(f, "invalid castling field '{s}'"),
            FenError::BadEnPassant(s) => write!(f, "invalid en-passant square '{s}'"),
            FenError::BadCounter(s) => write!(f, "invalid move counter '{s}'"),
            FenError::KingCount { color, count } => {
                write!(f, "{color:?} must have exactly one king, found {count}")
            }
            FenError::PawnOnBackRank => write!(f, "pawns cannot stand on rank 1 or 8"),
            FenError::OpponentInCheck => write!(f, "the side not to move is in check"),
        }
    }
}

impl std::error::Error for FenError {}

impl Position {
    pub fn from_fen(fen: &str) -> Result<Position, FenError> {
        let fields: Vec<&str> = fen.split_whitespace().collect();
        if fields.len() != 4 && fields.len() != 6 {
            return Err(FenError::FieldCount(fields.len()));
        }
        let mut pos = Position::empty();

        parse_placement(&mut pos, fields[0])?;

        pos.side_to_move = match fields[1] {
            "w" => Color::White,
            "b" => Color::Black,
            other => return Err(FenError::BadSideToMove(other.to_string())),
        };

        pos.castling = parse_castling(fields[2])?;

        pos.en_passant = match fields[3] {
            "-" => None,
            text => {
                let sq = Square::parse(text).ok_or_else(|| FenError::BadEnPassant(text.into()))?;
                // The target sits behind the pawn that just double-pushed.
                let expected_rank = if pos.side_to_move == Color::White {
                    5
                } else {
                    2
                };
                if sq.rank() != expected_rank {
                    return Err(FenError::BadEnPassant(text.into()));
                }
                Some(sq)
            }
        };

        if fields.len() == 6 {
            pos.halfmove_clock = parse_counter(fields[4])?;
            pos.fullmove_number = parse_counter(fields[5])?.max(1);
        }

        validate(&pos)?;
        pos.hash = pos.compute_hash();
        Ok(pos)
    }

    pub fn to_fen(&self) -> String {
        let mut out = String::new();
        for rank in (0..8).rev() {
            let mut empty = 0;
            for file in 0..8 {
                match self.piece_at(Square::new(file, rank)) {
                    Some(p) => {
                        if empty > 0 {
                            out.push_str(&empty.to_string());
                            empty = 0;
                        }
                        out.push(p.fen_char());
                    }
                    None => empty += 1,
                }
            }
            if empty > 0 {
                out.push_str(&empty.to_string());
            }
            if rank > 0 {
                out.push('/');
            }
        }

        out.push_str(if self.side_to_move == Color::White {
            " w "
        } else {
            " b "
        });

        let rights = self.castling;
        let flags = [
            (CastlingRights::WHITE_KING, 'K'),
            (CastlingRights::WHITE_QUEEN, 'Q'),
            (CastlingRights::BLACK_KING, 'k'),
            (CastlingRights::BLACK_QUEEN, 'q'),
        ];
        let castling: String = flags
            .iter()
            .filter(|(f, _)| rights.has(*f))
            .map(|(_, c)| c)
            .collect();
        out.push_str(if castling.is_empty() { "-" } else { &castling });

        match self.en_passant {
            Some(sq) => out.push_str(&format!(" {sq}")),
            None => out.push_str(" -"),
        }
        out.push_str(&format!(
            " {} {}",
            self.halfmove_clock, self.fullmove_number
        ));
        out
    }
}

fn parse_placement(pos: &mut Position, text: &str) -> Result<(), FenError> {
    let ranks: Vec<&str> = text.split('/').collect();
    if ranks.len() != 8 {
        return Err(FenError::RankCount(ranks.len()));
    }
    for (i, rank_text) in ranks.iter().enumerate() {
        let rank = 7 - i as u8;
        let bad = || FenError::BadRank {
            rank: rank + 1,
            text: rank_text.to_string(),
        };
        let mut file = 0u8;
        for c in rank_text.chars() {
            if let Some(skip) = c.to_digit(10).filter(|d| (1..=8).contains(d)) {
                file += skip as u8;
            } else {
                let piece = Piece::from_fen_char(c).ok_or_else(bad)?;
                if file >= 8 {
                    return Err(bad());
                }
                pos.put_piece(Square::new(file, rank), piece);
                file += 1;
            }
            if file > 8 {
                return Err(bad());
            }
        }
        if file != 8 {
            return Err(bad());
        }
    }
    Ok(())
}

fn parse_castling(text: &str) -> Result<CastlingRights, FenError> {
    if text == "-" {
        return Ok(CastlingRights::NONE);
    }
    let mut bits = 0u8;
    for c in text.chars() {
        let flag = match c {
            'K' => CastlingRights::WHITE_KING,
            'Q' => CastlingRights::WHITE_QUEEN,
            'k' => CastlingRights::BLACK_KING,
            'q' => CastlingRights::BLACK_QUEEN,
            _ => return Err(FenError::BadCastling(text.to_string())),
        };
        if bits & flag != 0 {
            return Err(FenError::BadCastling(text.to_string()));
        }
        bits |= flag;
    }
    Ok(CastlingRights::from_bits(bits))
}

fn parse_counter(text: &str) -> Result<u16, FenError> {
    text.parse()
        .map_err(|_| FenError::BadCounter(text.to_string()))
}

fn validate(pos: &Position) -> Result<(), FenError> {
    for color in Color::ALL {
        let count = pos.pieces(color, PieceKind::King).count();
        if count != 1 {
            return Err(FenError::KingCount { color, count });
        }
    }
    let back_ranks = Bitboard::rank(0) | Bitboard::rank(7);
    if (pos.by_kind[PieceKind::Pawn.index()] & back_ranks).any() {
        return Err(FenError::PawnOnBackRank);
    }
    let them = pos.side_to_move.flip();
    if pos.is_attacked(pos.king_square(them), pos.side_to_move) {
        return Err(FenError::OpponentInCheck);
    }
    Ok(())
}
