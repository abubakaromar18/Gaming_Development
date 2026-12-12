package atlas

import (
	"cmp"
	"errors"
	"fmt"
	"slices"

	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/maxrects"
)

// Sprite is one image to place, already trimmed to the size it will occupy.
type Sprite struct {
	Name string
	W, H int
}

// Frame is where a sprite ended up. X, Y, W, H describe the pixels on the page
// (excluding extrusion); when Rotated is true the sprite is stored turned 90°
// clockwise, so W and H are the sprite's height and width.
type Frame struct {
	Name       string
	Page       int
	X, Y, W, H int
	Rotated    bool
}

// Page is one atlas texture.
type Page struct {
	Width, Height int
}

// Layout is the result of packing. Frames are in the same order as the input
// sprites, so callers can zip them back together by index.
type Layout struct {
	Pages  []Page
	Frames []Frame
}

// Stats summarizes how well a layout uses texture memory.
type Stats struct {
	Pages      int
	PageArea   int     // total pixels across all pages
	SpriteArea int     // pixels covered by sprite content
	Occupancy  float64 // SpriteArea / PageArea
}

// Stats computes the layout's memory statistics.
func (l Layout) Stats() Stats {
	s := Stats{Pages: len(l.Pages)}
	for _, p := range l.Pages {
		s.PageArea += p.Width * p.Height
	}
	for _, f := range l.Frames {
		s.SpriteArea += f.W * f.H
	}
	if s.PageArea > 0 {
		s.Occupancy = float64(s.SpriteArea) / float64(s.PageArea)
	}
	return s
}

// ErrInvalidSprite reports an empty name, duplicate name or non-positive size.
var ErrInvalidSprite = errors.New("invalid sprite")

// TooLargeError means a sprite (plus padding and extrusion) is bigger than a
// page, in every allowed orientation.
type TooLargeError struct {
	Name                  string
	W, H                  int // sprite size including padding and extrusion
	PageWidth, PageHeight int // usable page area
}

func (e *TooLargeError) Error() string {
	return fmt.Sprintf("sprite %q needs %d×%d with padding/extrusion but a page only has %d×%d", e.Name, e.W, e.H, e.PageWidth, e.PageHeight)
}

// Pack lays sprites out on as few pages as it can, opening a new page only
// when a sprite fits on none of the existing ones. With opt.Tight it then
// searches for the smallest page that still holds the last page's sprites.
//
// Padding is handled by growing every sprite's footprint by Padding on its
// right and bottom and growing the bin by the same amount, so sprites end up
// exactly Padding apart and the last row/column wastes nothing. Extrusion
// grows the footprint by Extrude on all four sides.
func Pack(sprites []Sprite, opt Options) (Layout, error) {
	if err := opt.Validate(); err != nil {
		return Layout{}, err
	}
	if err := validateSprites(sprites); err != nil {
		return Layout{}, err
	}
	l, err := packGreedy(sprites, opt, 0)
	if err != nil {
		return Layout{}, err
	}
	if opt.Tight && len(l.Pages) > 0 {
		tightenLastPage(sprites, &l, opt)
	}
	return l, nil
}

// errPageLimit stops packGreedy early when a size probe needs too many pages.
var errPageLimit = errors.New("page limit reached")

// packGreedy is the online packer: sprites in sort order, each into the first
// page with room. maxPages > 0 makes it give up as soon as that many pages are
// not enough. Options must already be valid.
func packGreedy(sprites []Sprite, opt Options, maxPages int) (Layout, error) {
	grow := 2*opt.Extrude + opt.Padding
	binW := opt.MaxWidth - 2*opt.Border + opt.Padding
	binH := opt.MaxHeight - 2*opt.Border + opt.Padding

	frames := make([]Frame, len(sprites))
	var bins []*maxrects.Bin
	for _, i := range sortedIndices(sprites, opt.Sort) {
		s := sprites[i]
		fw, fh := s.W+grow, s.H+grow
		fits := (fw <= binW && fh <= binH) || (opt.AllowRotate && fh <= binW && fw <= binH)
		if !fits {
			return Layout{}, &TooLargeError{s.Name, fw, fh, binW - opt.Padding, binH - opt.Padding}
		}

		page, p, ok := -1, maxrects.Placement{}, false
		for pi, b := range bins {
			if p, ok = b.Insert(fw, fh); ok {
				page = pi
				break
			}
		}
		if !ok {
			if maxPages > 0 && len(bins) == maxPages {
				return Layout{}, errPageLimit
			}
			b, err := maxrects.NewBin(binW, binH, opt.Heuristic, opt.AllowRotate)
			if err != nil {
				return Layout{}, err
			}
			bins = append(bins, b)
			page = len(bins) - 1
			if p, ok = b.Insert(fw, fh); !ok {
				// Unreachable: the size check above guarantees an empty bin fits it.
				return Layout{}, fmt.Errorf("sprite %q did not fit an empty page", s.Name)
			}
		}
		frames[i] = Frame{
			Name:    s.Name,
			Page:    page,
			X:       p.Rect.X + opt.Border + opt.Extrude,
			Y:       p.Rect.Y + opt.Border + opt.Extrude,
			W:       p.Rect.W - grow,
			H:       p.Rect.H - grow,
			Rotated: p.Rotated,
		}
	}

	pages := make([]Page, len(bins))
	for i, b := range bins {
		pages[i] = shrinkPage(b, opt)
	}
	return Layout{Pages: pages, Frames: frames}, nil
}

// tightenLastPage repacks the sprites of the last page into the smallest page
// it can find, and keeps the result only if it uses less area.
//
// Cropping a 1024² bin to its content is not enough: the greedy packer spreads
// sprites across the whole bin, so a page that "should" be 256×256 can come
// out 1024×80. Instead, for a set of candidate widths, binary-search the
// smallest height at which everything still fits on one page. Earlier pages
// are full by construction, so only the last one is worth the effort.
func tightenLastPage(sprites []Sprite, l *Layout, opt Options) {
	last := len(l.Pages) - 1
	var idx []int
	var sub []Sprite
	for i, f := range l.Frames {
		if f.Page == last {
			idx = append(idx, i)
			sub = append(sub, sprites[i])
		}
	}

	best, bestArea := Layout{}, l.Pages[last].Width*l.Pages[last].Height
	probe := func(w, h int) (Layout, bool) {
		o := opt
		o.MaxWidth, o.MaxHeight = w, h
		got, err := packGreedy(sub, o, 1)
		return got, err == nil
	}
	for _, w := range candidateSizes(opt.MaxWidth, opt) {
		heights := candidateSizes(opt.MaxHeight, opt)
		// Smallest index whose height fits. Fit is monotonic in practice (a
		// taller bin only adds free space), and every accepted layout was
		// really packed, so a rare non-monotonic step can only cost area.
		lo, hi := 0, len(heights)
		var found Layout
		for lo < hi {
			mid := (lo + hi) / 2
			if got, ok := probe(w, heights[mid]); ok {
				found, hi = got, mid
			} else {
				lo = mid + 1
			}
		}
		if found.Pages == nil {
			continue
		}
		if a := found.Pages[0].Width * found.Pages[0].Height; a < bestArea {
			best, bestArea = found, a
		}
	}
	if best.Pages == nil {
		return
	}
	l.Pages[last] = best.Pages[0]
	for k, i := range idx {
		f := best.Frames[k]
		f.Page = last
		l.Frames[i] = f
	}
}

// candidateSizes lists page sizes to try along one axis, up to limit:
// powers of two for power-of-two atlases, otherwise sixteenths of the limit.
func candidateSizes(limit int, opt Options) []int {
	var out []int
	minSize := 2*opt.Border + 1
	if opt.PowerOfTwo {
		for s := 1; s <= limit; s <<= 1 {
			if s >= minSize {
				out = append(out, s)
			}
		}
		return out
	}
	const steps = 16
	for k := 1; k <= steps; k++ {
		s := (limit*k + steps - 1) / steps
		if s >= minSize && (len(out) == 0 || out[len(out)-1] != s) {
			out = append(out, s)
		}
	}
	return out
}

// shrinkPage crops a page to its content. Bins are allocated at the maximum
// size, but a half-empty last page shouldn't cost a full texture.
func shrinkPage(b *maxrects.Bin, opt Options) Page {
	ew, eh := b.UsedExtent()
	// The extent includes the trailing padding of the right/bottom-most sprite.
	w := ew - opt.Padding + 2*opt.Border
	h := eh - opt.Padding + 2*opt.Border
	if opt.PowerOfTwo {
		w, h = min(nextPow2(w), opt.MaxWidth), min(nextPow2(h), opt.MaxHeight)
	}
	return Page{Width: w, Height: h}
}

func validateSprites(sprites []Sprite) error {
	seen := make(map[string]bool, len(sprites))
	var errs []error
	for i, s := range sprites {
		switch {
		case s.Name == "":
			errs = append(errs, fmt.Errorf("%w: sprite %d has no name", ErrInvalidSprite, i))
		case seen[s.Name]:
			errs = append(errs, fmt.Errorf("%w: duplicate name %q", ErrInvalidSprite, s.Name))
		}
		seen[s.Name] = true
		if s.W <= 0 || s.H <= 0 {
			errs = append(errs, fmt.Errorf("%w: %q has size %d×%d", ErrInvalidSprite, s.Name, s.W, s.H))
		}
	}
	return errors.Join(errs...)
}

// sortedIndices returns sprite indices in packing order. Keys sort descending;
// a secondary key and then the name break ties, so the order (and therefore
// the whole layout) never depends on input order except for SortNone.
func sortedIndices(sprites []Sprite, order SortOrder) []int {
	idx := make([]int, len(sprites))
	for i := range idx {
		idx[i] = i
	}
	if order == SortNone {
		return idx
	}
	key := func(s Sprite) (int, int) {
		long, short := max(s.W, s.H), min(s.W, s.H)
		switch order {
		case SortArea:
			return s.W * s.H, long
		case SortPerimeter:
			return s.W + s.H, long
		case SortHeight:
			return s.H, s.W
		case SortWidth:
			return s.W, s.H
		default: // SortMaxSide
			return long, short
		}
	}
	slices.SortStableFunc(idx, func(a, b int) int {
		a1, a2 := key(sprites[a])
		b1, b2 := key(sprites[b])
		if c := cmp.Compare(b1, a1); c != 0 {
			return c
		}
		if c := cmp.Compare(b2, a2); c != 0 {
			return c
		}
		return cmp.Compare(sprites[a].Name, sprites[b].Name)
	})
	return idx
}
