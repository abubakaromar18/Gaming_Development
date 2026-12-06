//! Perft against published node counts: the definitive move-generator test.
//!
//! The default run goes to depths that finish in a couple of seconds. The
//! `#[ignore]`d test runs every published depth (~600M nodes); run it with
//! `cargo test --release -- --ignored`.

mod common;

use bitboard_chess::core::suite::PERFT_SUITE;
use bitboard_chess::{divide, perft};
use common::{mirror_fen, pos};

/// Check each case up to the deepest depth whose count is <= `node_budget`.
fn check_suite(node_budget: u64) {
    for case in &PERFT_SUITE {
        let p = pos(case.fen);
        for (i, &expected) in case.counts.iter().enumerate() {
            if expected > node_budget {
                break;
            }
            let depth = i as u32 + 1;
            assert_eq!(perft(&p, depth), expected, "{} at depth {depth}", case.name);
        }
    }
}

#[test]
fn reference_positions_match_published_counts() {
    check_suite(5_000_000);
}

#[test]
#[ignore = "~600M nodes; run with `cargo test --release -- --ignored`"]
fn reference_positions_full_depth() {
    check_suite(u64::MAX);
}

#[test]
fn colour_mirrored_positions_have_identical_counts() {
    for case in &PERFT_SUITE {
        let mirrored = pos(&mirror_fen(case.fen));
        let original = pos(case.fen);
        assert_eq!(
            perft(&mirrored, 3),
            perft(&original, 3),
            "mirror of {}",
            case.name
        );
    }
}

#[test]
fn mirror_helper_is_an_involution() {
    for case in &PERFT_SUITE {
        assert_eq!(mirror_fen(&mirror_fen(case.fen)), case.fen);
    }
}

#[test]
fn divide_sums_to_perft_and_lists_every_root_move() {
    let p = pos(PERFT_SUITE[1].fen);
    let rows = divide(&p, 3);
    assert_eq!(rows.len(), 48);
    assert_eq!(rows.iter().map(|(_, n)| n).sum::<u64>(), 97_862);
    let names: Vec<String> = rows.iter().map(|(m, _)| m.to_string()).collect();
    let mut sorted = names.clone();
    sorted.sort();
    assert_eq!(names, sorted, "divide output is sorted");
}

#[test]
fn perft_zero_is_one_node() {
    assert_eq!(perft(&pos(PERFT_SUITE[0].fen), 0), 1);
}
