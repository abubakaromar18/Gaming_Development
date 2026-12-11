"""Headless checks of the pygame layer (SDL dummy drivers). Skipped if pygame is missing."""
import os
import random

import pytest

os.environ.setdefault("SDL_VIDEODRIVER", "dummy")
os.environ.setdefault("SDL_AUDIODRIVER", "dummy")
pygame = pytest.importorskip("pygame")

from sprite_animator.core import load_library  # noqa: E402
from sprite_animator.platform.app import autopilot_clip, parse_args, run  # noqa: E402
from sprite_animator.platform.art import build_sheet  # noqa: E402


def test_app_runs_headless_with_autopilot():
    assert run(["--frames", "600", "--seed", "3"]) == 0


def test_every_frame_used_by_a_clip_has_pixels():
    lib = load_library()
    sheet = build_sheet(lib.sheet)
    assert sheet.get_size() == lib.sheet.image_size
    used = {f for clip in lib.clips.values() for f in clip.frames}
    for index in used:
        r = lib.sheet.frame_rect(index)
        cell = sheet.subsurface((r.x, r.y, r.w, r.h))
        assert pygame.mask.from_surface(cell).count() > 50, f"frame {index} is blank"


def test_export_sheet_writes_a_png(tmp_path):
    out = tmp_path / "hero.png"
    assert run(["--export-sheet", str(out)]) == 0
    assert out.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"


def test_bad_clip_file_exits_with_an_error(tmp_path, capsys):
    path = tmp_path / "bad.json"
    path.write_text('{"clips": {}}')
    assert run(["--frames", "1", "--clips", str(path)]) == 2
    assert "sheet: is required" in capsys.readouterr().err


def test_autopilot_is_deterministic():
    names = ["a", "b", "c"]
    a, b = random.Random(1), random.Random(1)
    assert [autopilot_clip(a, names, f) for f in range(200)] == [autopilot_clip(b, names, f) for f in range(200)]


@pytest.mark.parametrize("bad", [["--speed", "5"], ["--frames", "-1"]])
def test_cli_rejects_bad_arguments(bad):
    with pytest.raises(SystemExit):
        parse_args(bad)
