// Package postfx holds the full-screen effect that runs after the scene (and
// any transition) has been composed: chromatic aberration, plus the timing
// curves that make it react to gameplay.
//
// Chromatic aberration imitates a cheap lens that focuses red, green and blue
// at slightly different points. In a shader it's three texture reads: red is
// sampled a little outward from the screen centre, blue a little inward,
// green in place. Games keep it subtle at rest and spike it on hits,
// explosions, damage and scene cuts, where the colour fringing reads as
// impact or disorientation.
package postfx

import (
	"fmt"
	"math"
)

// Offset is the displacement, in pixels, at which the red channel is sampled
// for the pixel centred at (px, py) on a width×height screen. Blue uses the
// negated offset and green none. The offset grows linearly from zero at the
// centre to `strength` pixels at the corners. The Kage aberration shader does
// the same computation.
func Offset(px, py float64, width, height int, strength float64) (dx, dy float64) {
	w, h := float64(width), float64(height)
	halfDiag := math.Hypot(w, h) / 2
	return (px - w/2) / halfDiag * strength, (py - h/2) / halfDiag * strength
}

// Bell maps transition progress to an aberration boost: 0 at both ends, 1 at
// the midpoint, where the two scenes are most mixed and the cut is hidden.
func Bell(progress float64) float64 {
	p := math.Max(0, math.Min(1, progress))
	return math.Sin(math.Pi * p)
}

// Pulse is an impulse that decays exponentially: Kick it on an impact, read
// Value every frame. Decay is expressed as a half-life so it behaves the same
// at any frame rate: two 8 ms steps decay exactly as much as one 16 ms step.
type Pulse struct {
	value    float64
	halfLife float64
	max      float64
}

// NewPulse creates a pulse that halves every halfLife seconds and never
// exceeds max, so a burst of hits saturates instead of blowing out the screen.
func NewPulse(halfLife, max float64) (*Pulse, error) {
	if !(halfLife > 0) || math.IsInf(halfLife, 0) {
		return nil, fmt.Errorf("postfx: half-life %v must be positive", halfLife)
	}
	if !(max > 0) || math.IsInf(max, 0) {
		return nil, fmt.Errorf("postfx: max %v must be positive", max)
	}
	return &Pulse{halfLife: halfLife, max: max}, nil
}

// Kick adds amount (ignored if not positive), capped at the pulse's max.
func (p *Pulse) Kick(amount float64) {
	if amount > 0 {
		p.value = math.Min(p.max, p.value+amount)
	}
}

// Update decays the pulse by dt seconds.
func (p *Pulse) Update(dt float64) error {
	if dt < 0 || math.IsNaN(dt) || math.IsInf(dt, 0) {
		return fmt.Errorf("postfx: dt %v must be a finite, non-negative number", dt)
	}
	p.value *= math.Exp2(-dt / p.halfLife)
	if p.value < 1e-4 {
		p.value = 0 // settle exactly, so "no effect" really means no extra pass
	}
	return nil
}

// Value is the current pulse strength.
func (p *Pulse) Value() float64 { return p.value }
