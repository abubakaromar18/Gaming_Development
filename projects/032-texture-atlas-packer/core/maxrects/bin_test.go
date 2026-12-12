package maxrects

import (
	"errors"
	"testing"
)

func mustBin(t *testing.T, w, h int, heur Heuristic, rotate bool) *Bin {
	t.Helper()
	b, err := NewBin(w, h, heur, rotate)
	if err != nil {
		t.Fatalf("NewBin: %v", err)
	}
	return b
}

func TestNewBinRejectsBadInput(t *testing.T) {
	if _, err := NewBin(0, 10, BestShortSideFit, false); !errors.Is(err, ErrInvalidSize) {
		t.Errorf("zero width: got %v, want ErrInvalidSize", err)
	}
	if _, err := NewBin(10, -1, BestShortSideFit, false); !errors.Is(err, ErrInvalidSize) {
		t.Errorf("negative height: got %v, want ErrInvalidSize", err)
	}
	if _, err := NewBin(10, 10, Heuristic(99), false); err == nil {
		t.Error("invalid heuristic accepted")
	}
}

func TestFirstRectGoesToOrigin(t *testing.T) {
	for _, h := range Heuristics() {
		b := mustBin(t, 64, 64, h, false)
		p, ok := b.Insert(10, 20)
		if !ok || p.Rect != (Rect{0, 0, 10, 20}) || p.Rotated {
			t.Errorf("%v: got %+v ok=%v, want origin placement", h, p, ok)
		}
	}
}

func TestExactFillUsesWholeBin(t *testing.T) {
	// Four 8×8 squares fill a 16×16 bin exactly, for every heuristic.
	for _, h := range Heuristics() {
		b := mustBin(t, 16, 16, h, false)
		for i := range 4 {
			if _, ok := b.Insert(8, 8); !ok {
				t.Fatalf("%v: square %d did not fit", h, i)
			}
		}
		if got := b.Occupancy(); got != 1 {
			t.Errorf("%v: occupancy %v, want 1", h, got)
		}
		if len(b.Free()) != 0 {
			t.Errorf("%v: free list %v, want empty", h, b.Free())
		}
		if _, ok := b.Insert(1, 1); ok {
			t.Errorf("%v: inserted into a full bin", h)
		}
	}
}

func TestRotationLetsTallRectFitWideSpace(t *testing.T) {
	noRot := mustBin(t, 30, 10, BestShortSideFit, false)
	if _, ok := noRot.Insert(10, 30); ok {
		t.Fatal("10×30 fit a 30×10 bin without rotation")
	}
	rot := mustBin(t, 30, 10, BestShortSideFit, true)
	p, ok := rot.Insert(10, 30)
	if !ok || !p.Rotated || p.Rect != (Rect{0, 0, 30, 10}) {
		t.Fatalf("got %+v ok=%v, want rotated 30×10 at origin", p, ok)
	}
}

func TestSquaresAreNeverRotated(t *testing.T) {
	b := mustBin(t, 32, 32, BestAreaFit, true)
	for range 16 {
		p, ok := b.Insert(8, 8)
		if !ok || p.Rotated {
			t.Fatalf("got %+v ok=%v", p, ok)
		}
	}
}

func TestInsertRejectsEmptyRects(t *testing.T) {
	b := mustBin(t, 8, 8, BestShortSideFit, true)
	if _, ok := b.Insert(0, 4); ok {
		t.Error("zero-width rect inserted")
	}
	if _, ok := b.Insert(4, -1); ok {
		t.Error("negative-height rect inserted")
	}
}

func TestMaxRectsUsesSpaceAGuillotineCutWouldWaste(t *testing.T) {
	// A 20×10 bar at the origin leaves an L-shaped hole. MaxRects keeps both
	// arms of the L as overlapping maximal rectangles, so a 10×20 bar can
	// still go down the right side.
	b := mustBin(t, 30, 30, BottomLeft, false)
	b.Insert(20, 10)
	free := b.Free()
	want := []Rect{{20, 0, 10, 30}, {0, 10, 30, 20}}
	if len(free) != len(want) {
		t.Fatalf("free = %v, want %v", free, want)
	}
	for i := range want {
		if free[i] != want[i] {
			t.Fatalf("free = %v, want %v", free, want)
		}
	}
	if p, ok := b.Insert(10, 30); !ok || p.Rect != (Rect{20, 0, 10, 30}) {
		t.Fatalf("got %+v ok=%v, want the full-height right column", p, ok)
	}
}

func TestHeuristicsChooseDifferentSpots(t *testing.T) {
	// Free space after setup: a 10×100 column on the right and a 90×40 band at
	// the bottom (plus their overlap). A 10×30 rect fits both.
	setup := func(h Heuristic) *Bin {
		b := mustBin(t, 100, 100, h, false)
		if p, ok := b.Insert(90, 60); !ok || p.Rect != (Rect{0, 0, 90, 60}) {
			t.Fatalf("%v setup placed %+v", h, p)
		}
		return b
	}

	// Short-side fit: the 10-wide column leaves a short side of 0.
	if p, _ := setup(BestShortSideFit).Insert(10, 30); p.Rect.X != 90 {
		t.Errorf("bssf placed at %+v, want the right column", p.Rect)
	}
	// Bottom-left: the column's top (y=0) beats the band's top (y=60).
	if p, _ := setup(BottomLeft).Insert(10, 30); p.Rect != (Rect{90, 0, 10, 30}) {
		t.Errorf("bl placed at %+v, want (90,0)", p.Rect)
	}
	// Area fit: the column (1000) is smaller than the band (100×40=4000).
	if p, _ := setup(BestAreaFit).Insert(10, 30); p.Rect.X != 90 {
		t.Errorf("baf placed at %+v, want the right column", p.Rect)
	}
	// Contact point: the band corner at (0,60) touches the left wall (30), the
	// placed block above (10) = 40; the column top touches top wall (10),
	// right wall (30) and the block's side (30) = 70.
	if p, _ := setup(ContactPoint).Insert(10, 30); p.Rect != (Rect{90, 0, 10, 30}) {
		t.Errorf("cp placed at %+v, want (90,0)", p.Rect)
	}
}

func TestUsedExtentAndCopies(t *testing.T) {
	b := mustBin(t, 100, 100, BottomLeft, false)
	b.Insert(30, 10)
	b.Insert(20, 40)
	if w, h := b.UsedExtent(); w != 50 || h != 40 {
		t.Errorf("extent = %d×%d, want 50×40", w, h)
	}
	used := b.Used()
	used[0] = Rect{}
	if b.Used()[0] == (Rect{}) {
		t.Error("Used returned the internal slice")
	}
}

func TestParseHeuristicRoundTrip(t *testing.T) {
	for _, h := range Heuristics() {
		got, err := ParseHeuristic(h.String())
		if err != nil || got != h {
			t.Errorf("ParseHeuristic(%q) = %v, %v", h.String(), got, err)
		}
	}
	if h, err := ParseHeuristic("BSSF"); err != nil || h != BestShortSideFit {
		t.Errorf("case-insensitive parse failed: %v %v", h, err)
	}
	if _, err := ParseHeuristic("guillotine"); err == nil {
		t.Error("unknown heuristic accepted")
	}
	if got := Heuristic(42).String(); got != "Heuristic(42)" {
		t.Errorf("invalid String() = %q", got)
	}
}
