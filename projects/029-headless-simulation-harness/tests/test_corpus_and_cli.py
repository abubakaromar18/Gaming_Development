import io
import json
from pathlib import Path

import pytest

from simharness.core.harness import CorpusError, FailureCase, Outcome, corpus_from_dict, corpus_to_dict, merge
from simharness.platform.cli import main

EXAMPLES = Path(__file__).resolve().parent.parent / "examples"


def run_cli(*argv, clock=None):
    out = io.StringIO()
    kwargs = {"clock": clock} if clock else {}
    code = main(list(argv), out=out, **kwargs)
    return code, out.getvalue()


# --- corpus -------------------------------------------------------------------


def case(seed, lineup=("Knight", "Mage")):
    return FailureCase(seed, lineup, ("greedy", "greedy"), 200, Outcome.CRASH, "boom")


def test_corpus_round_trips_through_json():
    cases = [case(1), case(2, ("Mage", "Rogue"))]
    assert corpus_from_dict(json.loads(json.dumps(corpus_to_dict(cases)))) == cases


def test_merge_deduplicates_by_seed_lineup_and_agents():
    merged = merge([case(1), case(2)], [case(2), case(3), case(1, ("Mage", "Knight"))])
    assert [(c.seed, c.lineup) for c in merged] == [
        (1, ("Knight", "Mage")),
        (2, ("Knight", "Mage")),
        (3, ("Knight", "Mage")),
        (1, ("Mage", "Knight")),
    ]


@pytest.mark.parametrize(
    "data, message",
    [
        ({"version": 99, "cases": []}, "version 1"),
        ({"version": 1, "cases": {}}, "must be a list"),
        ({"version": 1, "cases": [{"seed": 1}]}, "missing field"),
        ({"version": 1, "cases": [dict(case(1).to_dict(), outcome="melted")]}, "malformed"),
        ({"version": 1, "cases": [dict(case(1).to_dict(), lineup=["A"])]}, "exactly two"),
    ],
)
def test_corpus_validation(data, message):
    with pytest.raises(CorpusError, match=message):
        corpus_from_dict(data)


# --- CLI ----------------------------------------------------------------------


def test_run_prints_report_writes_json_and_exits_clean(tmp_path, clock):
    report = tmp_path / "report.json"
    code, out = run_cli("run", "--matches", "20", "--workers", "1", "--json", str(report), clock=clock)
    assert code == 0
    assert "Simulated 320 matches in 2.50s" in out
    assert "Win rate vs other entrants" in out and "Matchups" in out and "Action usage" in out
    data = json.loads(report.read_text())
    assert data["total_matches"] == 320
    assert data["config"]["agents"] == ["greedy", "greedy"]
    assert set(data["entrants"]) == {"Knight", "Rogue", "Mage", "Cleric"}


def test_run_is_reproducible_across_worker_counts(tmp_path):
    paths = []
    for workers in ("1", "2"):
        path = tmp_path / f"r{workers}.json"
        run_cli("run", "--matches", "10", "--seed", "5", "--workers", workers, "--json", str(path))
        data = json.loads(path.read_text())
        data.pop("elapsed_seconds")
        paths.append(data)
    assert paths[0] == paths[1]


def test_strict_mode_fails_on_balance_warnings_from_the_launch_roster():
    roster = str(EXAMPLES / "roster_v1_launch.json")
    code, out = run_cli("run", "--roster", roster, "--matches", "60", "--workers", "1", "--max-turns", "120")
    assert code == 0  # warnings alone don't fail a normal run
    assert "Knight looks overpowered" in out
    assert "Cleric vs Cleric" in out and "hit the turn cap" in out
    strict, _ = run_cli(
        "run", "--roster", roster, "--matches", "60", "--workers", "1", "--max-turns", "120", "--strict"
    )
    assert strict == 1


def test_run_subset_of_heroes_without_mirrors():
    code, out = run_cli("run", "--heroes", "Knight,Mage", "--no-mirrors", "--matches", "5", "--workers", "1")
    assert code == 0
    assert "Simulated 10 matches" in out


def test_repro_prints_a_trace_and_matches_the_seed():
    code, out = run_cli("repro", "--match-seed", "42", "--lineup", "Mage,Rogue")
    again = run_cli("repro", "--match-seed", "42", "--lineup", "Mage,Rogue")[1]
    assert code == 0 and out == again
    assert out.splitlines()[1].strip().startswith("start  Mage 80/80hp")
    assert "Outcome: win:" in out


def test_replay_reports_fixed_cases(tmp_path):
    corpus = tmp_path / "corpus.json"
    corpus.write_text(json.dumps(corpus_to_dict([case(7)])))
    code, out = run_cli("replay", str(corpus))
    assert code == 0
    assert "[fixed] seed 7 Knight vs Mage: win (was crash)" in out
    assert "1/1 saved failure(s) no longer reproduce" in out


@pytest.mark.parametrize(
    "argv, message",
    [
        (["run", "--agents", "genius"], "--agents must be"),
        (["run", "--heroes", "Knight,Bob"], "unknown entrants"),
        (["run", "--matches", "0"], "matches_per_pairing"),
        (["run", "--roster", "missing.json"], "cannot read roster"),
        (["repro", "--match-seed", "1", "--lineup", "Knight"], "--lineup must be"),
        (["replay", "missing.json"], "cannot read corpus"),
    ],
)
def test_bad_input_exits_2_with_a_message(argv, message, capsys):
    assert main(argv, out=io.StringIO()) == 2
    assert message in capsys.readouterr().err


def test_invalid_roster_file_is_explained(tmp_path, capsys):
    bad = tmp_path / "bad.json"
    bad.write_text(json.dumps({"heroes": [{"name": "X"}]}))
    assert main(["run", "--roster", str(bad)], out=io.StringIO()) == 2
    assert "invalid roster" in capsys.readouterr().err
    bad.write_text("{not json")
    assert main(["run", "--roster", str(bad)], out=io.StringIO()) == 2
    assert "not valid JSON" in capsys.readouterr().err


def test_bugs_fail_the_run_and_land_in_a_replayable_corpus(tmp_path, monkeypatch):
    from toy_games import CountdownGame

    from simharness.platform import cli

    monkeypatch.setattr(cli, "_game", lambda roster: CountdownGame(bug="crash"))
    corpus = tmp_path / "corpus.json"
    code, out = run_cli("run", "--agents", "random", "--matches", "30", "--workers", "1", "--corpus", str(corpus))
    assert code == 1
    assert "[BUG] crash:" in out and "ZeroDivisionError" in out
    saved = corpus_from_dict(json.loads(corpus.read_text()))
    assert saved and all(c.outcome is Outcome.CRASH for c in saved)

    _, again = run_cli("run", "--agents", "random", "--matches", "30", "--workers", "1", "--corpus", str(corpus))
    assert f"Saved 0 new failure(s) to {corpus} ({len(saved)} total)" in again

    code, out = run_cli("replay", str(corpus))
    assert code == 1
    assert f"0/{len(saved)} saved failure(s) no longer reproduce" in out
