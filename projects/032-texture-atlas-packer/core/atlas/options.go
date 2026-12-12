// Package atlas turns a list of sprite sizes into a multi-page texture atlas
// layout. It knows nothing about pixels: it works on names and sizes, adds the
// padding and extrusion GPUs need, and drives a MaxRects bin per page.
package atlas

import (
	"errors"
	"fmt"
	"strings"

	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/maxrects"
)

// SortOrder is the order sprites are fed to the packer. Online bin packing is
// greedy, so feeding big, awkward sprites first leaves small ones to fill the
// gaps; the best order depends on the sprite set.
type SortOrder int

const (
	SortNone      SortOrder = iota // input order
	SortArea                       // largest area first
	SortMaxSide                    // longest side first
	SortPerimeter                  // largest W+H first
	SortHeight                     // tallest first
	SortWidth                      // widest first
)

var sortNames = [...]string{
	SortNone:      "none",
	SortArea:      "area",
	SortMaxSide:   "maxside",
	SortPerimeter: "perimeter",
	SortHeight:    "height",
	SortWidth:     "width",
}

// SortOrders lists every order in declaration order.
func SortOrders() []SortOrder {
	return []SortOrder{SortNone, SortArea, SortMaxSide, SortPerimeter, SortHeight, SortWidth}
}

// Valid reports whether s is a declared order.
func (s SortOrder) Valid() bool { return s >= 0 && int(s) < len(sortNames) }

// String returns the CLI name of the order.
func (s SortOrder) String() string {
	if !s.Valid() {
		return fmt.Sprintf("SortOrder(%d)", int(s))
	}
	return sortNames[s]
}

// ParseSortOrder accepts the names returned by String, case-insensitively.
func ParseSortOrder(s string) (SortOrder, error) {
	for i, name := range sortNames {
		if strings.EqualFold(s, name) {
			return SortOrder(i), nil
		}
	}
	return 0, fmt.Errorf("unknown sort order %q (want one of %s)", s, strings.Join(sortNames[:], ", "))
}

// Options configures a layout. All sizes are in pixels.
type Options struct {
	MaxWidth, MaxHeight int // largest page the target GPU/engine accepts

	// Padding is empty space between neighbouring sprites. Without it, bilinear
	// filtering and mipmapping sample a neighbour's pixels at sprite edges.
	Padding int
	// Border is empty space between sprites and the page edge.
	Border int
	// Extrude repeats each sprite's edge pixels outward this many times, so
	// filtering at the edge samples the sprite's own colour, not padding.
	Extrude int

	AllowRotate bool // let sprites be stored rotated 90° clockwise
	// Tight searches for the smallest last page instead of just cropping it.
	Tight      bool
	PowerOfTwo bool // round page sizes up to powers of two (older GPUs, mip chains)

	Heuristic maxrects.Heuristic
	Sort      SortOrder
}

// DefaultOptions are sensible settings for a modern 2D game.
func DefaultOptions() Options {
	return Options{
		MaxWidth:    1024,
		MaxHeight:   1024,
		Padding:     2,
		AllowRotate: true,
		Tight:       true,
		Heuristic:   maxrects.BestShortSideFit,
		Sort:        SortMaxSide,
	}
}

// Validate reports every problem with o at once.
func (o Options) Validate() error {
	var errs []error
	if o.MaxWidth <= 0 || o.MaxHeight <= 0 {
		errs = append(errs, fmt.Errorf("max page size must be positive, got %d×%d", o.MaxWidth, o.MaxHeight))
	}
	if o.Padding < 0 || o.Border < 0 || o.Extrude < 0 {
		errs = append(errs, fmt.Errorf("padding, border and extrude must be >= 0, got %d, %d, %d", o.Padding, o.Border, o.Extrude))
	}
	if o.MaxWidth > 0 && o.MaxHeight > 0 && o.Border >= 0 &&
		(o.MaxWidth-2*o.Border <= 0 || o.MaxHeight-2*o.Border <= 0) {
		errs = append(errs, fmt.Errorf("border %d leaves no room on a %d×%d page", o.Border, o.MaxWidth, o.MaxHeight))
	}
	if o.PowerOfTwo && (!isPow2(o.MaxWidth) || !isPow2(o.MaxHeight)) {
		errs = append(errs, fmt.Errorf("power-of-two pages need a power-of-two max size, got %d×%d", o.MaxWidth, o.MaxHeight))
	}
	if !o.Heuristic.Valid() {
		errs = append(errs, fmt.Errorf("invalid heuristic %v", o.Heuristic))
	}
	if !o.Sort.Valid() {
		errs = append(errs, fmt.Errorf("invalid sort order %v", o.Sort))
	}
	return errors.Join(errs...)
}

func isPow2(n int) bool { return n > 0 && n&(n-1) == 0 }

func nextPow2(n int) int {
	p := 1
	for p < n {
		p <<= 1
	}
	return p
}
