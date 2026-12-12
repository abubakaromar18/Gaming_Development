package raster

import (
	"image"
	"image/color"
	"testing"
)

// gradient makes a w×h sprite where every pixel has a unique colour, so any
// mix-up in rotation or offsets shows up as a mismatch.
func gradient(w, h int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.SetNRGBA(x, y, color.NRGBA{uint8(x * 16), uint8(y * 16), uint8(x + y), 255})
		}
	}
	return img
}

func TestTrimFindsOpaqueBounds(t *testing.T) {
	img := image.NewNRGBA(image.Rect(0, 0, 10, 8))
	img.SetNRGBA(3, 2, color.NRGBA{255, 0, 0, 255})
	img.SetNRGBA(6, 5, color.NRGBA{0, 255, 0, 40})
	img.SetNRGBA(9, 7, color.NRGBA{0, 0, 255, 5}) // below threshold
	r, empty := Trim(img, 10)
	if empty || r != image.Rect(3, 2, 7, 6) {
		t.Fatalf("Trim = %v empty=%v, want (3,2)-(7,6)", r, empty)
	}
	if r, _ := Trim(img, 0); r != image.Rect(3, 2, 10, 8) {
		t.Fatalf("threshold 0 Trim = %v, want the faint pixel included", r)
	}
}

func TestTrimRespectsNonZeroOrigin(t *testing.T) {
	img := image.NewNRGBA(image.Rect(100, 50, 110, 60))
	img.SetNRGBA(105, 55, color.NRGBA{1, 2, 3, 255})
	if r, _ := Trim(img, 0); r != image.Rect(105, 55, 106, 56) {
		t.Fatalf("Trim = %v", r)
	}
}

func TestTrimEmptyImage(t *testing.T) {
	img := image.NewNRGBA(image.Rect(2, 3, 12, 13))
	r, empty := Trim(img, 0)
	if !empty || r != image.Rect(2, 3, 3, 4) {
		t.Fatalf("Trim = %v empty=%v, want a 1×1 rect at the origin", r, empty)
	}
}

func TestDrawUprightCopiesExactly(t *testing.T) {
	src := gradient(5, 3)
	page := image.NewNRGBA(image.Rect(0, 0, 10, 10))
	Draw(page, Placement{Src: src, SrcRect: src.Bounds(), X: 2, Y: 4})
	if m, ok := Compare(src, src.Bounds(), page.SubImage(image.Rect(2, 4, 7, 7))); !ok {
		t.Fatalf("mismatch %+v", m)
	}
	if page.NRGBAAt(1, 4).A != 0 || page.NRGBAAt(7, 4).A != 0 {
		t.Fatal("Draw wrote outside the sprite with Extrude=0")
	}
}

func TestDrawRotatedIsClockwise(t *testing.T) {
	src := gradient(4, 2) // 4 wide, 2 tall → stored 2 wide, 4 tall
	page := image.NewNRGBA(image.Rect(0, 0, 2, 4))
	p := Placement{Src: src, SrcRect: src.Bounds(), Rotated: true}
	if w, h := p.Size(); w != 2 || h != 4 {
		t.Fatalf("Size = %d×%d, want 2×4", w, h)
	}
	Draw(page, p)
	// Clockwise: source top-left → page top-right; source bottom-left → page top-left.
	if page.NRGBAAt(1, 0) != src.NRGBAAt(0, 0) {
		t.Error("source top-left should land at page top-right")
	}
	if page.NRGBAAt(0, 0) != src.NRGBAAt(0, 1) {
		t.Error("source bottom-left should land at page top-left")
	}
	if page.NRGBAAt(1, 3) != src.NRGBAAt(3, 0) {
		t.Error("source top-right should land at page bottom-right")
	}
}

func TestDrawThenExtractRoundTrips(t *testing.T) {
	src := gradient(12, 9)
	trim := image.Rect(2, 1, 11, 7) // a sub-rectangle, as after trimming
	for _, rotated := range []bool{false, true} {
		page := image.NewNRGBA(image.Rect(0, 0, 32, 32))
		p := Placement{Src: src, SrcRect: trim, X: 5, Y: 6, Rotated: rotated, Extrude: 2}
		Draw(page, p)
		w, h := p.Size()
		got := Extract(page, image.Rect(5, 6, 5+w, 6+h), rotated)
		if m, ok := Compare(src, trim, got); !ok {
			t.Fatalf("rotated=%v: mismatch %+v", rotated, m)
		}
	}
}

func TestExtrusionRepeatsEdgePixels(t *testing.T) {
	src := gradient(3, 3)
	page := image.NewNRGBA(image.Rect(0, 0, 9, 9))
	Draw(page, Placement{Src: src, SrcRect: src.Bounds(), X: 3, Y: 3, Extrude: 2})
	cases := []struct{ px, py, sx, sy int }{
		{1, 4, 0, 1}, // left of the sprite: copies the left column
		{7, 4, 2, 1}, // right
		{4, 1, 1, 0}, // above
		{4, 7, 1, 2}, // below
		{1, 1, 0, 0}, // corner extrusion copies the corner pixel
		{7, 7, 2, 2},
	}
	for _, c := range cases {
		if page.NRGBAAt(c.px, c.py) != src.NRGBAAt(c.sx, c.sy) {
			t.Errorf("page(%d,%d) = %v, want src(%d,%d) = %v", c.px, c.py, page.NRGBAAt(c.px, c.py), c.sx, c.sy, src.NRGBAAt(c.sx, c.sy))
		}
	}
	if page.NRGBAAt(0, 0).A != 0 {
		t.Error("extrusion went past 2 pixels")
	}
}

func TestCompare(t *testing.T) {
	a := gradient(3, 3)
	b := gradient(3, 3)
	if _, ok := Compare(a, a.Bounds(), b); !ok {
		t.Fatal("identical images differ")
	}
	b.SetNRGBA(1, 2, color.NRGBA{9, 9, 9, 255})
	if m, ok := Compare(a, a.Bounds(), b); ok || m.X != 1 || m.Y != 2 {
		t.Fatalf("got %+v ok=%v, want mismatch at (1,2)", m, ok)
	}
	if _, ok := Compare(a, a.Bounds(), gradient(2, 3)); ok {
		t.Fatal("different sizes compared equal")
	}
	// Invisible pixels with different RGB are equal.
	c, d := image.NewNRGBA(image.Rect(0, 0, 1, 1)), image.NewNRGBA(image.Rect(0, 0, 1, 1))
	c.SetNRGBA(0, 0, color.NRGBA{200, 1, 1, 0})
	if _, ok := Compare(c, c.Bounds(), d); !ok {
		t.Fatal("transparent pixels should compare equal")
	}
}
