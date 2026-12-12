package atlas

import "github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/maxrects"

// Trial is one heuristic × sort-order attempt.
type Trial struct {
	Options Options
	Layout  Layout
	Stats   Stats
}

// Compare packs the sprites once per heuristic and sort order (ignoring the
// Heuristic and Sort fields of opt) and returns every attempt in a fixed order.
// No single heuristic wins on every sprite set, and packing is cheap next to
// the GPU memory it saves, so offline tools simply try them all.
func Compare(sprites []Sprite, opt Options) ([]Trial, error) {
	var trials []Trial
	for _, h := range maxrects.Heuristics() {
		for _, s := range SortOrders() {
			o := opt
			o.Heuristic, o.Sort = h, s
			l, err := Pack(sprites, o)
			if err != nil {
				// Sprite and option errors don't depend on the heuristic.
				return nil, err
			}
			trials = append(trials, Trial{Options: o, Layout: l, Stats: l.Stats()})
		}
	}
	return trials, nil
}

// Better reports whether a is a better result than b: fewer pages first (each
// page is a texture bind and usually a draw-call break), then less total
// texture memory.
func Better(a, b Stats) bool {
	if a.Pages != b.Pages {
		return a.Pages < b.Pages
	}
	return a.PageArea < b.PageArea
}

// PackBest runs Compare and returns the best trial. Ties keep the earliest
// trial, so the choice is deterministic.
func PackBest(sprites []Sprite, opt Options) (Trial, error) {
	trials, err := Compare(sprites, opt)
	if err != nil {
		return Trial{}, err
	}
	best := trials[0]
	for _, t := range trials[1:] {
		if Better(t.Stats, best.Stats) {
			best = t
		}
	}
	return best, nil
}
