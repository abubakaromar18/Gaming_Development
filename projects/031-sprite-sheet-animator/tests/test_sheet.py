import pytest

from sprite_animator.core import Rect, SheetLayout


def test_frames_read_left_to_right_then_down():
    layout = SheetLayout(16, 8, columns=4, rows=2)
    assert layout.frame_count == 8
    assert layout.frame_rect(0) == Rect(0, 0, 16, 8)
    assert layout.frame_rect(3) == Rect(48, 0, 16, 8)
    assert layout.frame_rect(4) == Rect(0, 8, 16, 8)
    assert layout.cell(6) == (2, 1)


def test_margin_and_spacing_offset_every_frame():
    layout = SheetLayout(10, 10, columns=3, rows=2, margin=2, spacing=1)
    assert layout.frame_rect(0) == Rect(2, 2, 10, 10)
    assert layout.frame_rect(1) == Rect(13, 2, 10, 10)
    assert layout.frame_rect(5) == Rect(24, 13, 10, 10)
    assert layout.image_size == (2 * 2 + 3 * 10 + 2 * 1, 2 * 2 + 2 * 10 + 1)


def test_frames_never_overlap_and_fit_inside_the_image():
    layout = SheetLayout(7, 5, columns=5, rows=4, margin=3, spacing=2)
    w, h = layout.image_size
    rects = [layout.frame_rect(i) for i in range(layout.frame_count)]
    for r in rects:
        assert r.x >= 0 and r.y >= 0 and r.x + r.w <= w and r.y + r.h <= h
    for i, a in enumerate(rects):
        for b in rects[i + 1:]:
            assert a.x + a.w <= b.x or b.x + b.w <= a.x or a.y + a.h <= b.y or b.y + b.h <= a.y


@pytest.mark.parametrize("index", [-1, 8, 100])
def test_out_of_range_frames_raise(index):
    with pytest.raises(IndexError, match="outside the sheet"):
        SheetLayout(4, 4, 4, 2).frame_rect(index)


@pytest.mark.parametrize(
    "kwargs",
    [
        dict(frame_width=0, frame_height=4, columns=1, rows=1),
        dict(frame_width=4, frame_height=4, columns=-1, rows=1),
        dict(frame_width=4, frame_height=4, columns=1, rows=1, margin=-1),
        dict(frame_width=4.5, frame_height=4, columns=1, rows=1),
        dict(frame_width=True, frame_height=4, columns=1, rows=1),
    ],
)
def test_invalid_layouts_are_rejected(kwargs):
    with pytest.raises(ValueError):
        SheetLayout(**kwargs)
