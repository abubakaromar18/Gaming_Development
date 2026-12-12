package maxrects

import (
	"fmt"
	"math/rand/v2"
	"testing"
)

// checkInvariants verifies everything MaxRects promises after any sequence of
// inserts: placed rectangles are in bounds and disjoint, free rectangles are in
// bounds, never overlap placed ones, and none contains another.
func checkInvariants(t *testing.T, b *Bin) {
	t.Helper()
	bounds := Rect{0, 0, b.Width(), b.Height()}
	used, free := b.Used(), b.Free()
	area := 0
	for i, u := range used {
		area += u.Area()
		if !bounds.Contains(u) {
			t.Fatalf("used %v outside bin %v", u, bounds)
		}
		for _, v := range used[i+1:] {
			if u.Intersects(v) {
				t.Fatalf("used rects overlap: %v and %v", u, v)
			}
		}
		for _, f := range free {
			if u.Intersects(f) {
				t.Fatalf("free %v overlaps used %v", f, u)
			}
		}
	}
	for i, f := range free {
		if f.W <= 0 || f.H <= 0 || !bounds.Contains(f) {
			t.Fatalf("bad free rect %v", f)
		}
		for j, g := range free {
			if i != j && g.Contains(f) {
				t.Fatalf("free %v is contained in free %v", f, g)
			}
		}
	}
	if want := float64(area) / float64(bounds.Area()); b.Occupancy() != want {
		t.Fatalf("occupancy %v, want %v", b.Occupancy(), want)
	}
}

func TestRandomInsertsKeepInvariants(t *testing.T) {
	for _, h := range Heuristics() {
		for _, rotate := range []bool{false, true} {
			t.Run(fmt.Sprintf("%v/rotate=%v", h, rotate), func(t *testing.T) {
				rng := rand.New(rand.NewPCG(uint64(h)+1, 0x5eed))
				b := mustBin(t, 256, 192, h, rotate)
				for range 400 {
					w, hh := 1+rng.IntN(40), 1+rng.IntN(40)
					p, ok := b.Insert(w, hh)
					if ok {
						pw, ph := w, hh
						if p.Rotated {
							pw, ph = hh, w
						}
						if p.Rect.W != pw || p.Rect.H != ph {
							t.Fatalf("placed %v for request %d×%d rotated=%v", p.Rect, w, hh, p.Rotated)
						}
					}
					checkInvariants(t, b)
				}
			})
		}
	}
}

func TestFailedInsertMeansNoFreeRectFits(t *testing.T) {
	// Free rectangles are maximal, so "nothing fits" must be exactly "no free
	// rectangle is big enough" — the packer never misses a legal spot.
	rng := rand.New(rand.NewPCG(7, 7))
	b := mustBin(t, 128, 128, BestAreaFit, false)
	for range 300 {
		w, h := 1+rng.IntN(48), 1+rng.IntN(48)
		if _, ok := b.Insert(w, h); ok {
			continue
		}
		for _, f := range b.Free() {
			if f.W >= w && f.H >= h {
				t.Fatalf("%d×%d rejected but free rect %v fits it", w, h, f)
			}
		}
	}
}

func TestPackingIsDeterministic(t *testing.T) {
	run := func() []Placement {
		rng := rand.New(rand.NewPCG(99, 1))
		b := mustBin(t, 200, 200, ContactPoint, true)
		var out []Placement
		for range 150 {
			p, _ := b.Insert(1+rng.IntN(30), 1+rng.IntN(30))
			out = append(out, p)
		}
		return out
	}
	a, b := run(), run()
	for i := range a {
		if a[i] != b[i] {
			t.Fatalf("run differs at %d: %+v vs %+v", i, a[i], b[i])
		}
	}
}

func TestStressManySmallRectsReachHighOccupancy(t *testing.T) {
	// 4096 random 4–16 px sprites into a 1024² bin. MaxRects with short-side
	// fit routinely clears 85%; a regression in splitting or pruning shows up
	// here as a sharp drop.
	rng := rand.New(rand.NewPCG(2026, 12))
	b := mustBin(t, 1024, 1024, BestShortSideFit, true)
	for range 20000 {
		b.Insert(4+rng.IntN(13), 4+rng.IntN(13))
	}
	if occ := b.Occupancy(); occ < 0.85 {
		t.Fatalf("occupancy %.3f, want >= 0.85", occ)
	}
}

func BenchmarkInsert(b *testing.B) {
	for _, n := range []int{100, 500, 2000} {
		for _, h := range Heuristics() {
			b.Run(fmt.Sprintf("n=%d/%v", n, h), func(b *testing.B) {
				rng := rand.New(rand.NewPCG(1, 2))
				sizes := make([][2]int, n)
				for i := range sizes {
					sizes[i] = [2]int{4 + rng.IntN(60), 4 + rng.IntN(60)}
				}
				b.ResetTimer()
				for range b.N {
					bin, _ := NewBin(2048, 2048, h, true)
					for _, s := range sizes {
						bin.Insert(s[0], s[1])
					}
				}
				b.ReportMetric(float64(b.Elapsed().Nanoseconds())/float64(b.N*n), "ns/rect")
			})
		}
	}
}
