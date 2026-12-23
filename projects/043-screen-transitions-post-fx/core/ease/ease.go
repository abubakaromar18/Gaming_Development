// Package ease provides the easing curves that shape a transition's progress.
//
// A transition's clock runs linearly from 0 to 1. Feeding that through a curve
// before it reaches the shader is what makes a wipe feel like it accelerates
// out of the old scene and settles into the new one. Every curve here maps
// 0→0 and 1→1 and never leaves [0, 1], so masks built on top of them are
// guaranteed to start fully on the old scene and end fully on the new one.
package ease

import (
	"fmt"
	"sort"
	"strings"
)

// Func maps linear progress t in [0, 1] to eased progress in [0, 1].
type Func func(t float64) float64

var curves = map[string]Func{
	"linear":   func(t float64) float64 { return t },
	"smooth":   func(t float64) float64 { return t * t * (3 - 2*t) },
	"in-quad":  func(t float64) float64 { return t * t },
	"out-quad": func(t float64) float64 { return 1 - (1-t)*(1-t) },
	"in-out-cubic": func(t float64) float64 {
		if t < 0.5 {
			return 4 * t * t * t
		}
		u := -2*t + 2
		return 1 - u*u*u/2
	},
}

// Get returns the named curve. The returned function clamps its input to
// [0, 1], so callers may pass a raw elapsed/duration ratio.
func Get(name string) (Func, error) {
	f, ok := curves[name]
	if !ok {
		return nil, fmt.Errorf("ease: unknown curve %q (have %s)", name, strings.Join(Names(), ", "))
	}
	return func(t float64) float64 { return f(clamp01(t)) }, nil
}

// Names lists the available curves in sorted order.
func Names() []string {
	names := make([]string, 0, len(curves))
	for n := range curves {
		names = append(names, n)
	}
	sort.Strings(names)
	return names
}

func clamp01(t float64) float64 {
	switch {
	case t < 0 || t != t: // NaN collapses to the start
		return 0
	case t > 1:
		return 1
	}
	return t
}
