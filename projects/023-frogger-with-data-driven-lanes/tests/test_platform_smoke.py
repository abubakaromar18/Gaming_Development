"""Headless checks of the pygame layer (SDL dummy drivers). Skipped if pygame is missing."""
import json
import os
import random

import pytest

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")
pytest.importorskip("pygame")

from frogger.platform.app import autopilot_hop, parse_args, run  # noqa: E402
from helpers import tiny_raw  # noqa: E402


def test_app_runs_headless_with_autopilot():
    assert run(["--frames", "900", "--seed", "4", "--cell", "24"]) == 0


def test_app_runs_a_custom_level_file(tmp_path):
    path = tmp_path / "tiny.json"
    path.write_text(json.dumps(tiny_raw()))
    assert run(["--frames", "120", "--level-file", str(path), "--level", "2"]) == 0


def test_bad_level_file_exits_with_an_error(tmp_path, capsys):
    path = tmp_path / "bad.json"
    path.write_text('{"width": 7}')
    assert run(["--frames", "1", "--level-file", str(path)]) == 2
    assert "homes: is required" in capsys.readouterr().err


def test_autopilot_is_deterministic():
    a, b = random.Random(1), random.Random(1)
    assert [autopilot_hop(a, f) for f in range(200)] == [autopilot_hop(b, f) for f in range(200)]


def test_cli_rejects_bad_arguments():
    for bad in (["--level", "0"], ["--cell", "8"], ["--frames", "-1"]):
        with pytest.raises(SystemExit):
            parse_args(bad)
