mod common;

use bitboard_chess::core::suite::PERFT_SUITE;
use bitboard_chess::{CastlingRights, Color, FenError, Piece, PieceKind, Position, START_FEN};
use common::{pos, sq};

#[test]
fn round_trips_reference_positions() {
    for case in &PERFT_SUITE {
        assert_eq!(pos(case.fen).to_fen(), case.fen);
    }
}

#[test]
fn parses_start_position_fields() {
    let p = Position::startpos();
    assert_eq!(p.to_fen(), START_FEN);
    assert_eq!(p.side_to_move(), Color::White);
    assert_eq!(p.castling(), CastlingRights::ALL);
    assert_eq!(p.en_passant(), None);
    assert_eq!(
        p.piece_at(sq("e1")),
        Some(Piece::new(Color::White, PieceKind::King))
    );
    assert_eq!(
        p.piece_at(sq("d8")),
        Some(Piece::new(Color::Black, PieceKind::Queen))
    );
    assert_eq!(p.occupied().count(), 32);
}

#[test]
fn counters_are_optional() {
    let p = pos("4k3/8/8/8/8/8/8/4K3 b - -");
    assert_eq!((p.halfmove_clock(), p.fullmove_number()), (0, 1));
    assert_eq!(p.side_to_move(), Color::Black);
}

/// Predicate that recognises the expected error variant.
type ErrorCheck = fn(&FenError) -> bool;

#[test]
fn rejects_malformed_input_with_specific_errors() {
    let cases: &[(&str, ErrorCheck)] = &[
        ("", |e| matches!(e, FenError::FieldCount(0))),
        ("8/8/8/8/8/8/8 w - - 0 1", |e| {
            matches!(e, FenError::RankCount(7))
        }),
        ("4k3/8/8/8/8/8/8/4K4 w - - 0 1", |e| {
            matches!(e, FenError::BadRank { rank: 1, .. })
        }),
        ("4k3/8/8/8/8/8/8/4K2 w - - 0 1", |e| {
            matches!(e, FenError::BadRank { rank: 1, .. })
        }),
        ("4k3/8/8/8/8/8/8/4X3 w - - 0 1", |e| {
            matches!(e, FenError::BadRank { .. })
        }),
        ("4k3/8/8/8/8/8/8/4K3 x - - 0 1", |e| {
            matches!(e, FenError::BadSideToMove(_))
        }),
        ("4k3/8/8/8/8/8/8/4K3 w KK - 0 1", |e| {
            matches!(e, FenError::BadCastling(_))
        }),
        ("4k3/8/8/8/8/8/8/4K3 w Z - 0 1", |e| {
            matches!(e, FenError::BadCastling(_))
        }),
        ("4k3/8/8/8/8/8/8/4K3 w - e4 0 1", |e| {
            matches!(e, FenError::BadEnPassant(_))
        }),
        ("4k3/8/8/8/8/8/8/4K3 w - - x 1", |e| {
            matches!(e, FenError::BadCounter(_))
        }),
        ("8/8/8/8/8/8/8/4K3 w - - 0 1", |e| {
            matches!(
                e,
                FenError::KingCount {
                    color: Color::Black,
                    count: 0
                }
            )
        }),
        ("4k3/8/8/8/8/8/8/3KK3 w - - 0 1", |e| {
            matches!(
                e,
                FenError::KingCount {
                    color: Color::White,
                    count: 2
                }
            )
        }),
        ("P3k3/8/8/8/8/8/8/4K3 w - - 0 1", |e| {
            matches!(e, FenError::PawnOnBackRank)
        }),
        ("4k3/8/8/8/8/8/4R3/4K3 w - - 0 1", |e| {
            matches!(e, FenError::OpponentInCheck)
        }),
    ];
    for (fen, check) in cases {
        match Position::from_fen(fen) {
            Ok(_) => panic!("accepted invalid FEN '{fen}'"),
            Err(e) => assert!(check(&e), "'{fen}' gave unexpected error {e:?}"),
        }
    }
}

#[test]
fn errors_have_readable_messages() {
    let err = Position::from_fen("8/8/8/8/8/8/8/4K3 w - - 0 1").unwrap_err();
    assert_eq!(err.to_string(), "Black must have exactly one king, found 0");
}
