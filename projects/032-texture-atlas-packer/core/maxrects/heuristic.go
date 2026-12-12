package maxrects

import (
	"fmt"
	"strings"
)

// Heuristic chooses which free rectangle a new rectangle goes into. Each one
// scores every candidate position; the lowest score wins and ties keep the
// first candidate found, so packing is deterministic.
type Heuristic int

const (
	// BestShortSideFit minimizes the shorter leftover side. Usually the best
	// all-rounder: it leaves long, thin offcuts that later sprites can fill.
	BestShortSideFit Heuristic = iota
	// BestLongSideFit minimizes the longer leftover side.
	BestLongSideFit
	// BestAreaFit picks the smallest free rectangle that still fits.
	BestAreaFit
	// BottomLeft is Tetris-style placement: lowest bottom edge, then leftmost.
	// With Y pointing down this packs toward the top-left corner.
	BottomLeft
	// ContactPoint maximizes the perimeter touching the bin edges and already
	// placed rectangles, which keeps the packing compact.
	ContactPoint
)

var heuristicNames = [...]string{
	BestShortSideFit: "bssf",
	BestLongSideFit:  "blsf",
	BestAreaFit:      "baf",
	BottomLeft:       "bl",
	ContactPoint:     "cp",
}

// Heuristics lists every heuristic in declaration order.
func Heuristics() []Heuristic {
	return []Heuristic{BestShortSideFit, BestLongSideFit, BestAreaFit, BottomLeft, ContactPoint}
}

// Valid reports whether h is one of the declared heuristics.
func (h Heuristic) Valid() bool { return h >= 0 && int(h) < len(heuristicNames) }

// String returns the short CLI name (bssf, blsf, baf, bl, cp).
func (h Heuristic) String() string {
	if !h.Valid() {
		return fmt.Sprintf("Heuristic(%d)", int(h))
	}
	return heuristicNames[h]
}

// ParseHeuristic accepts the short names returned by String, case-insensitively.
func ParseHeuristic(s string) (Heuristic, error) {
	for i, name := range heuristicNames {
		if strings.EqualFold(s, name) {
			return Heuristic(i), nil
		}
	}
	return 0, fmt.Errorf("unknown heuristic %q (want one of %s)", s, strings.Join(heuristicNames[:], ", "))
}
