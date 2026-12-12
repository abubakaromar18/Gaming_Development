// Package maxrects implements the MaxRects rectangle bin packer described by
// Jukka Jylänki in "A Thousand Ways to Pack the Bin" (2010).
//
// The packer keeps a list of *maximal* free rectangles: every free rectangle is
// as large as it can be, so free rectangles overlap each other. Placing a
// rectangle splits every free rectangle it touches into up to four new maximal
// rectangles, and any free rectangle fully contained in another is pruned.
// Overlapping free space is what lets MaxRects beat guillotine and shelf
// packers: a sprite can use space that a single straight cut would have split
// in two.
//
// Coordinates use image conventions: X grows right, Y grows down.
package maxrects

// Rect is an axis-aligned integer rectangle. W and H are sizes, not corners.
type Rect struct {
	X, Y, W, H int
}

// Right is the exclusive right edge.
func (r Rect) Right() int { return r.X + r.W }

// Bottom is the exclusive bottom edge.
func (r Rect) Bottom() int { return r.Y + r.H }

// Area is W × H.
func (r Rect) Area() int { return r.W * r.H }

// Contains reports whether o lies entirely inside r (edges may touch).
func (r Rect) Contains(o Rect) bool {
	return o.X >= r.X && o.Y >= r.Y && o.Right() <= r.Right() && o.Bottom() <= r.Bottom()
}

// Intersects reports whether r and o share any area. Touching edges do not count.
func (r Rect) Intersects(o Rect) bool {
	return r.X < o.Right() && o.X < r.Right() && r.Y < o.Bottom() && o.Y < r.Bottom()
}

// overlap1D returns the length of the shared part of [a1,a2) and [b1,b2).
func overlap1D(a1, a2, b1, b2 int) int {
	lo, hi := max(a1, b1), min(a2, b2)
	if hi < lo {
		return 0
	}
	return hi - lo
}
