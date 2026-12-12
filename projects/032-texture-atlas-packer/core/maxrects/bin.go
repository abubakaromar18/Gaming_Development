package maxrects

import (
	"errors"
	"fmt"
)

// Placement is where Insert put a rectangle. When Rotated is true the
// rectangle was turned 90°, so Rect.W and Rect.H are the requested height and
// width.
type Placement struct {
	Rect    Rect
	Rotated bool
}

// ErrInvalidSize is returned by NewBin for non-positive dimensions.
var ErrInvalidSize = errors.New("maxrects: bin dimensions must be positive")

// Bin is one fixed-size MaxRects bin. It is not safe for concurrent use.
type Bin struct {
	width, height int
	heuristic     Heuristic
	allowRotate   bool

	free     []Rect // maximal free rectangles; none contains another
	used     []Rect
	usedArea int
}

// NewBin returns an empty width × height bin.
func NewBin(width, height int, h Heuristic, allowRotate bool) (*Bin, error) {
	if width <= 0 || height <= 0 {
		return nil, fmt.Errorf("%w: got %d×%d", ErrInvalidSize, width, height)
	}
	if !h.Valid() {
		return nil, fmt.Errorf("maxrects: invalid heuristic %v", h)
	}
	return &Bin{
		width:       width,
		height:      height,
		heuristic:   h,
		allowRotate: allowRotate,
		free:        []Rect{{0, 0, width, height}},
	}, nil
}

// Width is the bin width.
func (b *Bin) Width() int { return b.width }

// Height is the bin height.
func (b *Bin) Height() int { return b.height }

// Insert places a w × h rectangle using the bin's heuristic, rotating it if
// that is allowed and scores better. It returns false when nothing fits.
func (b *Bin) Insert(w, h int) (Placement, bool) {
	if w <= 0 || h <= 0 {
		return Placement{}, false
	}
	p, ok := b.find(w, h)
	if !ok {
		return Placement{}, false
	}
	b.place(p.Rect)
	return p, true
}

// Occupancy is the fraction of the bin covered by placed rectangles.
func (b *Bin) Occupancy() float64 {
	return float64(b.usedArea) / float64(b.width*b.height)
}

// UsedExtent is the bounding size of everything placed so far, measured from
// the origin. Callers use it to shrink a page to its content.
func (b *Bin) UsedExtent() (w, h int) {
	for _, u := range b.used {
		w, h = max(w, u.Right()), max(h, u.Bottom())
	}
	return w, h
}

// Used returns a copy of the placed rectangles in insertion order.
func (b *Bin) Used() []Rect { return append([]Rect(nil), b.used...) }

// Free returns a copy of the current maximal free rectangles.
func (b *Bin) Free() []Rect { return append([]Rect(nil), b.free...) }

// score orders candidate positions: lower primary wins, then lower secondary.
type score struct{ primary, secondary int }

func (s score) less(o score) bool {
	return s.primary < o.primary || (s.primary == o.primary && s.secondary < o.secondary)
}

// find scans every free rectangle, upright and (if allowed) rotated, and
// returns the best-scoring position.
func (b *Bin) find(w, h int) (Placement, bool) {
	var (
		best  Placement
		bestS score
		found bool
	)
	consider := func(fr Rect, pw, ph int, rotated bool) {
		if fr.W < pw || fr.H < ph {
			return
		}
		s := b.score(fr, pw, ph)
		if !found || s.less(bestS) {
			best, bestS, found = Placement{Rect{fr.X, fr.Y, pw, ph}, rotated}, s, true
		}
	}
	for _, fr := range b.free {
		consider(fr, w, h, false)
		if b.allowRotate && w != h {
			consider(fr, h, w, true)
		}
	}
	return best, found
}

// score rates putting a w × h rectangle at the top-left corner of free.
// Every MaxRects heuristic only ever places at a free rectangle's corner,
// because free rectangles are maximal: any other spot inside one is dominated.
func (b *Bin) score(free Rect, w, h int) score {
	leftW, leftH := free.W-w, free.H-h
	short, long := min(leftW, leftH), max(leftW, leftH)
	switch b.heuristic {
	case BestLongSideFit:
		return score{long, short}
	case BestAreaFit:
		return score{free.Area() - w*h, short}
	case BottomLeft:
		return score{free.Y + h, free.X}
	case ContactPoint:
		// Negated so that "more contact" sorts first; ties go bottom-left.
		return score{-b.contact(free.X, free.Y, w, h), free.Y + h}
	default: // BestShortSideFit
		return score{short, long}
	}
}

// contact sums the edge length a rectangle at (x,y,w,h) would share with the
// bin walls and with rectangles already placed.
func (b *Bin) contact(x, y, w, h int) int {
	total := 0
	if x == 0 || x+w == b.width {
		total += h
	}
	if y == 0 || y+h == b.height {
		total += w
	}
	for _, u := range b.used {
		if u.X == x+w || u.Right() == x {
			total += overlap1D(u.Y, u.Bottom(), y, y+h)
		}
		if u.Y == y+h || u.Bottom() == y {
			total += overlap1D(u.X, u.Right(), x, x+w)
		}
	}
	return total
}

// place commits r: every free rectangle it overlaps is replaced by the up to
// four maximal pieces left around r, then redundant pieces are pruned.
func (b *Bin) place(r Rect) {
	kept := b.free[:0] // filter in place; writes never pass reads
	var split []Rect
	for _, fr := range b.free {
		if !fr.Intersects(r) {
			kept = append(kept, fr)
			continue
		}
		split = appendSplits(split, fr, r)
	}
	b.free = pruneInto(kept, split)
	b.used = append(b.used, r)
	b.usedArea += r.Area()
}

// appendSplits adds the parts of fr not covered by r. Each part spans the full
// height or width of fr, so the parts overlap: that is what keeps them maximal.
func appendSplits(dst []Rect, fr, r Rect) []Rect {
	if r.X > fr.X { // left strip
		dst = append(dst, Rect{fr.X, fr.Y, r.X - fr.X, fr.H})
	}
	if r.Right() < fr.Right() { // right strip
		dst = append(dst, Rect{r.Right(), fr.Y, fr.Right() - r.Right(), fr.H})
	}
	if r.Y > fr.Y { // top strip
		dst = append(dst, Rect{fr.X, fr.Y, fr.W, r.Y - fr.Y})
	}
	if r.Bottom() < fr.Bottom() { // bottom strip
		dst = append(dst, Rect{fr.X, r.Bottom(), fr.W, fr.Bottom() - r.Bottom()})
	}
	return dst
}

// pruneInto appends to kept every split rectangle that is not contained in a
// kept rectangle or in another split rectangle.
//
// Only the new pieces need checking. The kept rectangles were already
// mutually non-contained, and a kept rectangle can never be inside a new piece:
// each piece lies inside a free rectangle that was itself not a superset of
// any kept one. That turns the classic O(n²) prune over the whole free list
// into O(len(split) × n).
func pruneInto(kept, split []Rect) []Rect {
	n := len(kept)
	for i, s := range split {
		if containedInAny(s, kept[:n]) {
			continue
		}
		dominated := false
		for j, o := range split {
			// A strictly larger piece wins; among equal pieces the first one wins.
			if i != j && o.Contains(s) && (o != s || j < i) {
				dominated = true
				break
			}
		}
		if !dominated {
			kept = append(kept, s)
		}
	}
	return kept
}

func containedInAny(r Rect, rects []Rect) bool {
	for _, o := range rects {
		if o.Contains(r) {
			return true
		}
	}
	return false
}
