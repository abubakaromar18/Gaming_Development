"""Headless checks of the pygame layer (SDL dummy drivers). Skipped if pygame is missing."""
import os

import pytest

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")
pytest.importorskip("pygame")

from isorender.platform.app import parse_args, run  # noqa: E402


def test_app_runs_headless_with_autopilot():
    assert run(["--frames", "200", "--seed", "3", "--map", "24", "--width", "640", "--height", "360"]) == 0


def test_cli_rejects_bad_arguments():
    for bad in (["--width", "0"], ["--frames", "-1"], ["--map", "1"]):
        with pytest.raises(SystemExit):
            parse_args(bad)
