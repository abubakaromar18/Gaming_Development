import pytest

from helpers import PROJ
from isorender.core import MAX_ZOOM, MIN_ZOOM, Camera


def test_focus_is_drawn_at_the_viewport_center():
    cam = Camera(PROJ, (800, 600), 5, 7)
    assert cam.to_screen(5, 7) == pytest.approx((400, 300))
    assert cam.to_relative(*cam.to_screen(2, 3)) == pytest.approx(PROJ.project(2, 3))


def test_zoom_at_keeps_the_ground_point_under_the_cursor():
    cam = Camera(PROJ, (800, 600), 5, 5)
    target = cam.projection.unproject(*cam.to_relative(650, 120))
    cam.zoom_at(1.7, 650, 120)
    assert cam.zoom == pytest.approx(1.7)
    assert cam.projection.unproject(*cam.to_relative(650, 120)) == pytest.approx(target)


def test_zoom_is_clamped_and_validated():
    cam = Camera(PROJ, (800, 600))
    cam.zoom_at(100, 0, 0)
    assert cam.zoom == MAX_ZOOM
    cam.zoom_at(1e-6, 0, 0)
    assert cam.zoom == MIN_ZOOM
    with pytest.raises(ValueError):
        cam.zoom_at(0, 0, 0)
    with pytest.raises(ValueError):
        Camera(PROJ, (0, 600))


def test_pan_moves_in_screen_space_and_clamps_to_the_map():
    cam = Camera(PROJ, (800, 600), 5, 5)
    before = cam.to_screen(5, 5)
    cam.pan(64, 0, (10, 10))                     # one tile width to the right
    after = cam.to_screen(5, 5)
    assert after == pytest.approx((before[0] - 64, before[1]))
    cam.pan(-1e6, -1e6, (10, 10))
    assert 0.0 <= cam.focus_x <= 10 and 0.0 <= cam.focus_y <= 10
    cam.pan(1e6, 1e6, (10, 10))
    assert cam.focus_y == 10
