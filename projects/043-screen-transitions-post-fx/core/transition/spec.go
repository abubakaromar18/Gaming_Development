// Package transition holds the screen-transition model: what a transition
// looks like (Spec), how a running one maps pixels to old/new scene (Mask), and
// the scene director that sequences them over time (Director).
//
// Nothing here touches the GPU. Mask.Uniforms produces the exact values the
// Kage shaders consume, and Mask.At is the same math on the CPU, used by the
// tests and by the headless contact-sheet renderer.
package transition

import (
	"errors"
	"fmt"
	"math"

	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/ease"
)

// Spec describes one transition. Fields that a kind doesn't use are ignored.
type Spec struct {
	Kind     Kind
	Duration float64 // seconds, > 0
	Easing   string  // a curve name from package ease

	// Softness is the width of the blended band between old and new scene, as
	// a fraction of the mask's 0..1 range. Wipe, Iris and Dissolve.
	Softness float64

	// Angle is the wipe's travel direction in radians; 0 sweeps left→right and
	// π/2 sweeps top→bottom (screen y points down).
	Angle float64

	// Center is the iris focus in normalised screen coordinates (0..1).
	Center [2]float64

	// EdgeWidth is how far ahead of the dissolve front the burn glow reaches,
	// and EdgeColor is its straight-alpha RGBA colour (alpha scales it).
	EdgeWidth float64
	EdgeColor [4]float64
}

// DefaultSpec returns a tuned, valid spec for the given kind.
func DefaultSpec(k Kind) Spec {
	s := Spec{
		Kind:      k,
		Duration:  0.8,
		Easing:    "in-out-cubic",
		Softness:  0.08,
		Center:    [2]float64{0.5, 0.5},
		EdgeWidth: 0.06,
		EdgeColor: [4]float64{1, 0.55, 0.15, 1},
	}
	switch k {
	case Fade:
		s.Easing = "smooth"
	case Iris:
		s.Softness = 0.03
	case Dissolve:
		s.Duration = 1.2
		s.Easing = "linear"
		s.Softness = 0.04
	}
	return s
}

// Validate reports every problem with the spec at once.
func (s Spec) Validate() error {
	var errs []error
	bad := func(format string, args ...any) { errs = append(errs, fmt.Errorf(format, args...)) }

	if !s.Kind.valid() {
		bad("kind %d is not a known transition", int(s.Kind))
	}
	if !(s.Duration > 0) || math.IsInf(s.Duration, 0) {
		bad("duration %v must be a positive number of seconds", s.Duration)
	}
	if _, err := ease.Get(s.Easing); err != nil {
		errs = append(errs, err)
	}
	if s.Kind != Fade && !(s.Softness > 0 && s.Softness <= 1) {
		bad("softness %v must be in (0, 1]", s.Softness)
	}
	if math.IsNaN(s.Angle) || math.IsInf(s.Angle, 0) {
		bad("angle %v must be finite", s.Angle)
	}
	for i, c := range s.Center {
		if !(c >= 0 && c <= 1) {
			bad("center[%d] %v must be in [0, 1]", i, c)
		}
	}
	if s.Kind == Dissolve && !(s.EdgeWidth > 0 && s.EdgeWidth <= 1) {
		bad("edge width %v must be in (0, 1]", s.EdgeWidth)
	}
	for i, c := range s.EdgeColor {
		if !(c >= 0 && c <= 1) {
			bad("edge color[%d] %v must be in [0, 1]", i, c)
		}
	}
	if err := errors.Join(errs...); err != nil {
		return fmt.Errorf("transition %s: %w", s.Kind, err)
	}
	return nil
}
