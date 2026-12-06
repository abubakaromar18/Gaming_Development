//! Strictly legal move generation.
//!
//! Many engines generate *pseudo-legal* moves and discard those that leave
//! the king in check after making them. This generator produces only legal
//! moves up front, using three masks computed once per position:
//!
//! * **checkers** – enemy pieces giving check. With two checkers only the
//!   king may move; with one, every other move must land in the
//!   **check mask** (capture the checker or block between it and the king).
//! * **pin rays** – for each of our pieces pinned to the king, the line it
//!   may still move along (towards or onto the pinning slider).
//! * **king safety** – a king target is tested with the king *removed* from
//!   the occupancy, so it cannot "hide" from a slider by stepping along the
//!   slider's own ray.
//!
//! En passant is the one move these masks can't fully describe (capturing
//! removes *two* pawns from a rank, which can expose the king sideways), so
//! it alone is verified by making it and testing the king.

use super::attacks::{
    between, bishop_attacks, king_attacks, knight_attacks, pawn_attacks, queen_attacks,
    rook_attacks,
};
use super::bitboard::Bitboard;
use super::moves::{Move, MoveList};
use super::position::{CastlingRights, Position};
use super::types::{Color, PieceKind, Square};

/// Every legal move in `pos`.
pub fn legal_moves(pos: &Position) -> MoveList {
    let mut list = MoveList::new();
    Generator::new(pos).generate(&mut list);
    list
}

struct Generator<'a> {
    pos: &'a Position,
    us: Color,
    them: Color,
    king: Square,
    ours: Bitboard,
    theirs: Bitboard,
    occupied: Bitboard,
    checkers: Bitboard,
    /// Destination squares allowed for non-king moves (FULL when not in check).
    check_mask: Bitboard,
    /// Per-square movement mask for pinned pieces (FULL when not pinned).
    pin_rays: [Bitboard; 64],
}

impl<'a> Generator<'a> {
    fn new(pos: &'a Position) -> Generator<'a> {
        let us = pos.side_to_move();
        let them = us.flip();
        let king = pos.king_square(us);
        let occupied = pos.occupied();
        let checkers = pos.attackers(king, them, occupied);

        let check_mask = match checkers.lsb() {
            None => Bitboard::FULL,
            Some(checker) => between(king, checker) | Bitboard::from_square(checker),
        };

        let mut gen = Generator {
            pos,
            us,
            them,
            king,
            ours: pos.occupied_by(us),
            theirs: pos.occupied_by(them),
            occupied,
            checkers,
            check_mask,
            pin_rays: [Bitboard::FULL; 64],
        };
        gen.find_pins();
        gen
    }

    /// Look from the king through *our* pieces as if they were transparent:
    /// any enemy slider seen that way with exactly one of our pieces in
    /// between pins that piece.
    fn find_pins(&mut self) {
        let pos = self.pos;
        let queens = pos.pieces(self.them, PieceKind::Queen);
        let straight = pos.pieces(self.them, PieceKind::Rook) | queens;
        let diagonal = pos.pieces(self.them, PieceKind::Bishop) | queens;
        let snipers = (rook_attacks(self.king, self.theirs) & straight)
            | (bishop_attacks(self.king, self.theirs) & diagonal);

        for sniper in snipers {
            let ray = between(self.king, sniper);
            let blockers = ray & self.occupied;
            if !blockers.has_many() {
                if let Some(pinned) = (blockers & self.ours).lsb() {
                    self.pin_rays[pinned.index()] = ray | Bitboard::from_square(sniper);
                }
            }
        }
    }

    fn generate(&self, list: &mut MoveList) {
        self.king_moves(list);
        if self.checkers.has_many() {
            return; // double check: only the king can respond
        }
        if self.checkers.is_empty() {
            self.castling(list);
        }
        self.pawn_moves(list);
        self.piece_moves(list, PieceKind::Knight, |sq, _| knight_attacks(sq));
        self.piece_moves(list, PieceKind::Bishop, bishop_attacks);
        self.piece_moves(list, PieceKind::Rook, rook_attacks);
        self.piece_moves(list, PieceKind::Queen, queen_attacks);
    }

    /// Emit quiet moves and captures from `from` to each square in `targets`.
    fn push_targets(&self, list: &mut MoveList, from: Square, targets: Bitboard) {
        for to in targets & self.theirs {
            list.push(Move::new(from, to, Move::CAPTURE));
        }
        for to in targets & !self.theirs {
            list.push(Move::new(from, to, Move::QUIET));
        }
    }

    fn king_moves(&self, list: &mut MoveList) {
        let without_king = self.occupied ^ Bitboard::from_square(self.king);
        let safe = king_attacks(self.king)
            .filter(|&to| self.pos.attackers(to, self.them, without_king).is_empty())
            .fold(Bitboard::EMPTY, |acc, to| acc | Bitboard::from_square(to));
        self.push_targets(list, self.king, safe & !self.ours);
    }

    fn piece_moves(
        &self,
        list: &mut MoveList,
        kind: PieceKind,
        attacks: impl Fn(Square, Bitboard) -> Bitboard,
    ) {
        for from in self.pos.pieces(self.us, kind) {
            let targets = attacks(from, self.occupied)
                & !self.ours
                & self.check_mask
                & self.pin_rays[from.index()];
            self.push_targets(list, from, targets);
        }
    }

    fn castling(&self, list: &mut MoveList) {
        let rank = self.us.back_rank();
        if self.king != Square::new(4, rank) {
            return;
        }
        let rights = self.pos.castling();
        let our_rook = |file| {
            self.pos
                .pieces(self.us, PieceKind::Rook)
                .contains(Square::new(file, rank))
        };
        let empty = |files: &[u8]| {
            files
                .iter()
                .all(|&f| !self.occupied.contains(Square::new(f, rank)))
        };
        let safe = |files: &[u8]| {
            files
                .iter()
                .all(|&f| !self.pos.is_attacked(Square::new(f, rank), self.them))
        };

        // The king may not pass through or land on an attacked square; the
        // b-file square on the queen side only needs to be empty.
        if rights.has(CastlingRights::king_side(self.us))
            && our_rook(7)
            && empty(&[5, 6])
            && safe(&[5, 6])
        {
            list.push(Move::new(
                self.king,
                Square::new(6, rank),
                Move::KING_CASTLE,
            ));
        }
        if rights.has(CastlingRights::queen_side(self.us))
            && our_rook(0)
            && empty(&[1, 2, 3])
            && safe(&[2, 3])
        {
            list.push(Move::new(
                self.king,
                Square::new(2, rank),
                Move::QUEEN_CASTLE,
            ));
        }
    }

    fn pawn_moves(&self, list: &mut MoveList) {
        let (forward, start_rank, promo_rank): (i8, u8, u8) = match self.us {
            Color::White => (8, 1, 7),
            Color::Black => (-8, 6, 0),
        };
        let step = |sq: Square| Square::from_index((sq.index() as i8 + forward) as u8);

        for from in self.pos.pieces(self.us, PieceKind::Pawn) {
            let allowed = self.check_mask & self.pin_rays[from.index()];

            let one = step(from);
            if !self.occupied.contains(one) {
                if allowed.contains(one) {
                    self.push_pawn_move(list, from, one, false, promo_rank);
                }
                if from.rank() == start_rank {
                    let two = step(one);
                    if !self.occupied.contains(two) && allowed.contains(two) {
                        list.push(Move::new(from, two, Move::DOUBLE_PUSH));
                    }
                }
            }

            for to in pawn_attacks(self.us, from) & self.theirs & allowed {
                self.push_pawn_move(list, from, to, true, promo_rank);
            }

            if let Some(ep) = self.pos.en_passant() {
                if pawn_attacks(self.us, from).contains(ep) {
                    let mv = Move::new(from, ep, Move::EN_PASSANT);
                    let after = self.pos.make_move(mv);
                    if !after.is_attacked(after.king_square(self.us), self.them) {
                        list.push(mv);
                    }
                }
            }
        }
    }

    fn push_pawn_move(
        &self,
        list: &mut MoveList,
        from: Square,
        to: Square,
        capture: bool,
        promo_rank: u8,
    ) {
        if to.rank() == promo_rank {
            for kind in PieceKind::PROMOTIONS {
                list.push(Move::promotion(from, to, kind, capture));
            }
        } else {
            let flag = if capture { Move::CAPTURE } else { Move::QUIET };
            list.push(Move::new(from, to, flag));
        }
    }
}
