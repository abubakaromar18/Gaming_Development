//! `perft` — command-line shell around the move generator.
//!
//! This is the only place that reads the clock or touches stdout; the core
//! library stays pure.

use std::process::ExitCode;
use std::time::Instant;

use bitboard_chess::core::suite::PERFT_SUITE;
use bitboard_chess::{divide, legal_moves, perft, Position, START_FEN};

const USAGE: &str = "\
usage: perft <command> [args]

commands:
  perft  <depth> [fen]   count leaf nodes to <depth>
  divide <depth> [fen]   per-root-move node counts (for debugging against another engine)
  moves  [fen]           list legal moves
  show   [fen]           print the board and game status
  bench  [max-depth]     run the reference suite, verify counts, report nodes/second

Options for every command taking a fen:
  --moves <uci>...       play these moves from the position first

The fen defaults to the initial position.";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("error: {message}\n\n{USAGE}");
            ExitCode::FAILURE
        }
    }
}

fn run(args: &[String]) -> Result<(), String> {
    let (command, rest) = args.split_first().ok_or("missing command")?;
    match command.as_str() {
        "perft" | "divide" => {
            let (depth_text, rest) = rest.split_first().ok_or("missing depth")?;
            let depth = parse_depth(depth_text)?;
            let pos = parse_position(rest)?;
            let started = Instant::now();
            let nodes = if command == "divide" {
                let rows = divide(&pos, depth);
                for (mv, count) in &rows {
                    println!("{mv}: {count}");
                }
                println!("\nmoves: {}", rows.len());
                rows.iter().map(|(_, n)| n).sum()
            } else {
                perft(&pos, depth)
            };
            report(nodes, started);
            Ok(())
        }
        "moves" => {
            let pos = parse_position(rest)?;
            let moves = legal_moves(&pos);
            let mut text: Vec<String> = moves.iter().map(|m| m.to_string()).collect();
            text.sort();
            println!("{} legal moves: {}", text.len(), text.join(" "));
            Ok(())
        }
        "show" => {
            let pos = parse_position(rest)?;
            println!("{pos}");
            println!(
                "status: {:?}{}",
                pos.status(),
                if pos.in_check() { " (in check)" } else { "" }
            );
            println!("hash:   {:016x}", pos.hash());
            Ok(())
        }
        "bench" => {
            let max_depth = match rest.first() {
                Some(text) => parse_depth(text)?,
                None => 5,
            };
            bench(max_depth)
        }
        other => Err(format!("unknown command '{other}'")),
    }
}

fn parse_depth(text: &str) -> Result<u32, String> {
    match text.parse::<u32>() {
        Ok(d) if (1..=12).contains(&d) => Ok(d),
        _ => Err(format!(
            "depth must be an integer from 1 to 12, got '{text}'"
        )),
    }
}

/// `[fen words...] [--moves uci...]` → position.
fn parse_position(args: &[String]) -> Result<Position, String> {
    let split = args
        .iter()
        .position(|a| a == "--moves")
        .unwrap_or(args.len());
    let fen = if split == 0 {
        START_FEN.to_string()
    } else {
        args[..split].join(" ")
    };
    let pos = Position::from_fen(&fen).map_err(|e| format!("bad FEN: {e}"))?;
    let moves: Vec<&str> = args
        .get(split + 1..)
        .unwrap_or(&[])
        .iter()
        .map(String::as_str)
        .collect();
    pos.play_uci(&moves).map_err(|e| e.to_string())
}

fn bench(max_depth: u32) -> Result<(), String> {
    let started = Instant::now();
    let mut total = 0u64;
    for case in &PERFT_SUITE {
        let depth = max_depth.min(case.counts.len() as u32);
        let expected = case.counts[depth as usize - 1];
        let pos = Position::from_fen(case.fen).map_err(|e| e.to_string())?;
        let t = Instant::now();
        let nodes = perft(&pos, depth);
        let verdict = if nodes == expected { "ok" } else { "MISMATCH" };
        println!(
            "{:<48} d{depth} {nodes:>12} {verdict:>8} {:>8.1} Mnps",
            case.name,
            mnps(nodes, t)
        );
        if nodes != expected {
            return Err(format!("{}: expected {expected}, got {nodes}", case.name));
        }
        total += nodes;
    }
    println!();
    report(total, started);
    Ok(())
}

fn mnps(nodes: u64, started: Instant) -> f64 {
    nodes as f64 / started.elapsed().as_secs_f64().max(1e-9) / 1e6
}

fn report(nodes: u64, started: Instant) {
    let secs = started.elapsed().as_secs_f64();
    println!(
        "nodes: {nodes}  time: {secs:.3}s  speed: {:.1} Mnps",
        mnps(nodes, started)
    );
}
