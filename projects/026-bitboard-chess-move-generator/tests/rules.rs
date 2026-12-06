//! Targeted rule tests. Perft proves the totals; these name the tricky
//! cases so a regression says *which* rule broke.

mod common;

use bitboard_chess::{legal_moves, perft, GameStatus, MoveParseError, PieceKind, Position};
use common::{mirror_fen, moves_from, pos, uci_moves};

#[test]
fn start_position_has_twenty_moves() {
    assert_eq!(legal_moves(&Position::startpos()).len(), 20);
}

#[test]
fn pinned_rook_may_only_slide_along_the_pin() {
    let p = pos("4k3/4r3/8/8/8/8/4R3/4K3 w - - 0 1");
    assert_eq!(
        moves_from(&p, "e2"),
        ["e2e3", "e2e4", "e2e5", "e2e6", "e2e7"]
    );
}

#[test]
fn pinned_knight_cannot_move() {
    let p = pos("4k3/8/8/b7/8/8/3N4/4K3 w - - 0 1");
    assert!(moves_from(&p, "d2").is_empty());
}

#[test]
fn double_check_allows_only_king_moves_and_king_cannot_retreat_along_the_ray() {
    // Rook a1 and knight f3 both check e1. The white rook on a7 could take
    // the a1 rook, but that cannot answer two checks. f1 looks free but is
    // on the a1 rook's ray once the king steps off e1.
    let p = pos("4k3/R7/8/8/8/5n2/8/r3K3 w - - 0 1");
    assert_eq!(uci_moves(&p), ["e1e2", "e1f2"]);
}

#[test]
fn single_check_can_be_blocked_or_captured() {
    // Bishop b4 checks e1; Nd2/Nc3 block (c3 and d2), a3 pawn can capture.
    let p = pos("4k3/8/8/8/1b6/P7/8/1N2K3 w - - 0 1");
    let moves = uci_moves(&p);
    for expected in ["a3b4", "b1c3", "b1d2"] {
        assert!(
            moves.contains(&expected.to_string()),
            "missing {expected}: {moves:?}"
        );
    }
    assert!(!moves.contains(&"b1a3".to_string()) && !moves.contains(&"a3a4".to_string()));
}

#[test]
fn en_passant_is_generated_and_removes_the_captured_pawn() {
    let p = Position::startpos()
        .play_uci(&["e2e4", "a7a6", "e4e5", "d7d5"])
        .unwrap();
    assert!(moves_from(&p, "e5").contains(&"e5d6".to_string()));
    let after = p.play_uci(&["e5d6"]).unwrap();
    assert_eq!(after.piece_at(common::sq("d5")), None);
    assert_eq!(
        after.piece_at(common::sq("d6")).unwrap().kind,
        PieceKind::Pawn
    );
}

#[test]
fn en_passant_that_exposes_the_king_along_the_rank_is_illegal() {
    // Capturing c6 would empty both b5 and c5, opening a5–h5 to the rook.
    let p = pos("8/8/8/KPp4r/8/8/8/4k3 w - c6 0 2");
    assert!(!uci_moves(&p).contains(&"b5c6".to_string()));
    // Same structure without the rook: the capture is fine.
    let p = pos("8/8/8/KPp5/8/8/8/4k3 w - c6 0 2");
    assert!(uci_moves(&p).contains(&"b5c6".to_string()));
}

#[test]
fn en_passant_can_capture_a_checking_pawn() {
    // Black's d7-d5 checks the king on c4; e5xd6 e.p. removes the checker.
    let p = pos("4k3/8/8/3pP3/2K5/8/8/8 w - d6 0 2");
    assert!(p.in_check());
    assert!(uci_moves(&p).contains(&"e5d6".to_string()));
}

#[test]
fn cannot_castle_through_an_attacked_square() {
    let p = pos("4k3/8/8/8/8/8/5r2/R3K2R w KQ - 0 1");
    let moves = uci_moves(&p);
    assert!(!moves.contains(&"e1g1".to_string()), "f1 is attacked");
    assert!(moves.contains(&"e1c1".to_string()));
}

#[test]
fn queen_side_castling_ignores_an_attack_on_b1() {
    let p = pos("4k3/8/8/8/8/8/1r6/R3K2R w KQ - 0 1");
    let moves = uci_moves(&p);
    assert!(moves.contains(&"e1c1".to_string()));
    assert!(moves.contains(&"e1g1".to_string()));
}

#[test]
fn cannot_castle_out_of_check_or_through_pieces() {
    let in_check = pos("4k3/8/8/8/8/8/4r3/R3K2R w KQ - 0 1");
    assert!(moves_from(&in_check, "e1")
        .iter()
        .all(|m| m != "e1g1" && m != "e1c1"));
    let blocked = pos("4k3/8/8/8/8/8/8/RN2K1NR w KQ - 0 1");
    assert!(moves_from(&blocked, "e1")
        .iter()
        .all(|m| m != "e1g1" && m != "e1c1"));
}

#[test]
fn castling_moves_the_rook_and_clears_rights() {
    let p = pos("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    let after = p.play_uci(&["e1g1"]).unwrap();
    assert_eq!(after.to_fen(), "r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1");
    let after = after.play_uci(&["e8c8"]).unwrap();
    assert_eq!(after.to_fen(), "2kr3r/8/8/8/8/8/8/R4RK1 w - - 2 2");
}

#[test]
fn capturing_a_rook_on_its_home_square_removes_that_castling_right() {
    let p = pos("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    let after = p.play_uci(&["a1a8"]).unwrap();
    assert_eq!(after.to_fen(), "R3k2r/8/8/8/8/8/8/4K2R b Kk - 0 1");
}

#[test]
fn promotions_generate_all_four_pieces() {
    let p = pos("1r5k/P7/8/8/8/8/8/K7 w - - 0 1");
    assert_eq!(
        moves_from(&p, "a7"),
        ["a7a8b", "a7a8n", "a7a8q", "a7a8r", "a7b8b", "a7b8n", "a7b8q", "a7b8r"]
    );
    let after = p.play_uci(&["a7b8n"]).unwrap();
    assert_eq!(after.to_fen(), "1N5k/8/8/8/8/8/8/K7 b - - 0 1");
}

#[test]
fn detects_checkmate_and_stalemate() {
    let fools_mate = Position::startpos()
        .play_uci(&["f2f3", "e7e5", "g2g4", "d8h4"])
        .unwrap();
    assert_eq!(fools_mate.status(), GameStatus::Checkmate);
    assert_eq!(
        pos("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1").status(),
        GameStatus::Stalemate
    );
    assert_eq!(Position::startpos().status(), GameStatus::Ongoing);
}

#[test]
fn parse_uci_move_reports_malformed_and_illegal_moves() {
    let p = Position::startpos();
    assert!(matches!(
        p.parse_uci_move("e2e5"),
        Err(MoveParseError::Illegal(_))
    ));
    assert!(matches!(
        p.parse_uci_move("e2"),
        Err(MoveParseError::Malformed(_))
    ));
    assert!(matches!(
        p.parse_uci_move("e2e4x"),
        Err(MoveParseError::Malformed(_))
    ));
    assert!(matches!(
        p.parse_uci_move("é2e4"),
        Err(MoveParseError::Malformed(_))
    ));
    assert_eq!(p.parse_uci_move("g1f3").unwrap().to_string(), "g1f3");
}

#[test]
fn make_move_never_mutates_the_original() {
    let p = Position::startpos();
    let before = p;
    let _ = p.play_uci(&["e2e4"]).unwrap();
    assert_eq!(p, before);
}

/// Classic tricky positions (from the "perftsuite" collections) at shallow
/// depth, checked in both colours. Each targets one rule.
#[test]
fn edge_case_positions() {
    let cases: &[(&str, u32, u64)] = &[
        // avoid illegal en passant capture
        ("8/5bk1/8/2Pp4/8/1K6/8/8 w - d6 0 1", 6, 824_064),
        // en passant capture checks opponent
        ("8/8/1k6/2b5/2pP4/8/5K2/8 b - d3 0 1", 6, 1_440_467),
        // short castling gives check
        ("5k2/8/8/8/8/8/8/4K2R w K - 0 1", 6, 661_072),
        // long castling gives check
        ("3k4/8/8/8/8/8/8/R3K3 w Q - 0 1", 6, 803_711),
        // castling (including losing rights due to rook capture)
        ("r3k2r/1b4bq/8/8/8/8/7B/R3K2R w KQkq - 0 1", 4, 1_274_206),
        // castling prevented
        ("r3k2r/8/3Q4/8/8/5q2/8/R3K2R b KQkq - 0 1", 4, 1_720_476),
        // promote out of check
        ("2K2r2/4P3/8/8/8/8/8/3k4 w - - 0 1", 6, 3_821_001),
        // discovered check
        ("8/8/1P2K3/8/2n5/1q6/8/5k2 b - - 0 1", 5, 1_004_658),
        // promote to give check
        ("4k3/1P6/8/8/8/8/K7/8 w - - 0 1", 6, 217_342),
        // under-promote to give check
        ("8/P1k5/K7/8/8/8/8/8 w - - 0 1", 6, 92_683),
        // self stalemate
        ("K1k5/8/P7/8/8/8/8/8 w - - 0 1", 6, 2_217),
        // stalemate & checkmate
        ("8/k1P5/8/1K6/8/8/8/8 w - - 0 1", 7, 567_584),
        ("8/8/2k5/5q2/5n2/8/5K2/8 b - - 0 1", 4, 23_527),
    ];
    for &(fen, depth, expected) in cases {
        assert_eq!(perft(&pos(fen), depth), expected, "{fen} depth {depth}");
        assert_eq!(
            perft(&pos(&mirror_fen(fen)), depth),
            expected,
            "mirror of {fen}"
        );
    }
}
