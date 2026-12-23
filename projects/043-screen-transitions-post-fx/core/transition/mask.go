package transition

import (
	"fmt"
	"math"
)

// Mask is one frame of a running transition, reduced to the handful of numbers
// a fragment shader needs. For every pixel it answers "how much of the new
// scene shows here?" (weight) and "how much burn glow is added?" (glow).
//
// All shaped kinds share one trick: each pixel gets a scalar key t in [0, 1]
// (its position along the wipe axis, its distance from the iris centre, or its
// noise value), and a front sweeps across that range. Pixels with a key behind
// the front show the new scene, with a smoothstep band of width Softness
// between the two. Changing the transition only changes how the key is made.
type Mask struct {
	Kind     Kind
	Progress float64 // eased progress, 0 = old scene, 1 = new scene

	// Front is where the reveal edge sits in key space. It runs from -EdgeWidth
	// to 1+Softness, so at Progress 0 no pixel is touched (not even by glow)
	// and at Progress 1 every pixel is fully revealed.
	Front    float64
	Softness float64

	Direction [2]float64 // wipe: unit travel direction
	Center    [2]float64 // iris: focus in uv
	Aspect    float64    // iris: width / height, keeps the circle round
	MaxRadius float64    // iris: distance from Center to the farthest corner

	EdgeWidth float64    // dissolve
	EdgeColor [4]float64 // dissolve
}

// NewMask builds the mask for a spec at an eased progress on a width×height
// target. The spec must be valid.
func NewMask(s Spec, progress float64, width, height int) (Mask, error) {
	if err := s.Validate(); err != nil {
		return Mask{}, err
	}
	if width <= 0 || height <= 0 {
		return Mask{}, fmt.Errorf("transition: target size %dx%d must be positive", width, height)
	}
	p := math.Max(0, math.Min(1, progress))
	m := Mask{
		Kind:      s.Kind,
		Progress:  p,
		Softness:  s.Softness,
		Direction: [2]float64{math.Cos(s.Angle), math.Sin(s.Angle)},
		Center:    s.Center,
		Aspect:    float64(width) / float64(height),
		EdgeColor: s.EdgeColor,
	}
	if s.Kind == Dissolve {
		m.EdgeWidth = s.EdgeWidth
	}
	m.Front = -m.EdgeWidth + p*(1+m.Softness+m.EdgeWidth)

	for _, corner := range [4][2]float64{{0, 0}, {1, 0}, {0, 1}, {1, 1}} {
		dx := (corner[0] - m.Center[0]) * m.Aspect
		dy := corner[1] - m.Center[1]
		m.MaxRadius = math.Max(m.MaxRadius, math.Hypot(dx, dy))
	}
	return m, nil
}

// At evaluates the mask at normalised pixel-centre coordinates (u, v), with
// v pointing down. n is the pixel's noise value in [0, 1]; only Dissolve
// reads it. This is the CPU twin of the Kage shaders: keep them in step.
func (m Mask) At(u, v, n float64) (weight, glow float64) {
	var key float64
	switch m.Kind {
	case Fade:
		return m.Progress, 0
	case Wipe:
		// Project onto the travel direction and rescale so the four screen
		// corners span exactly [0, 1] whatever the angle.
		extent := math.Abs(m.Direction[0]) + math.Abs(m.Direction[1])
		key = ((u-0.5)*m.Direction[0]+(v-0.5)*m.Direction[1])/extent + 0.5
	case Iris:
		key = math.Hypot((u-m.Center[0])*m.Aspect, v-m.Center[1]) / m.MaxRadius
	case Dissolve:
		key = n
	}
	behind := smoothstep(m.Front-m.Softness, m.Front, key)
	weight = 1 - behind
	if m.Kind == Dissolve {
		// Glow sits on the old-scene side of the front, fading out over
		// EdgeWidth: the "embers" just before a pixel burns away.
		glow = behind * (1 - smoothstep(m.Front, m.Front+m.EdgeWidth, key))
	}
	return weight, glow
}

// NeedsNoise reports whether the shader reads a noise texture (image 2).
func (m Mask) NeedsNoise() bool { return m.Kind == Dissolve }

// Uniforms returns the shader uniforms for this mask, typed the way
// Ebitengine expects: float → float32, vecN → []float32 of length N.
// The names match the `var` declarations in the matching .kage file; a test
// in package shaders keeps the two in sync.
func (m Mask) Uniforms() map[string]any {
	f := func(x float64) float32 { return float32(x) }
	switch m.Kind {
	case Fade:
		return map[string]any{"Progress": f(m.Progress)}
	case Wipe:
		return map[string]any{
			"Front":     f(m.Front),
			"Softness":  f(m.Softness),
			"Direction": []float32{f(m.Direction[0]), f(m.Direction[1])},
		}
	case Iris:
		return map[string]any{
			"Front":     f(m.Front),
			"Softness":  f(m.Softness),
			"Center":    []float32{f(m.Center[0]), f(m.Center[1])},
			"Aspect":    f(m.Aspect),
			"MaxRadius": f(m.MaxRadius),
		}
	case Dissolve:
		return map[string]any{
			"Front":     f(m.Front),
			"Softness":  f(m.Softness),
			"EdgeWidth": f(m.EdgeWidth),
			"EdgeColor": []float32{f(m.EdgeColor[0]), f(m.EdgeColor[1]), f(m.EdgeColor[2]), f(m.EdgeColor[3])},
		}
	}
	return nil
}

// smoothstep matches GLSL/Kage smoothstep for edge0 < edge1.
func smoothstep(edge0, edge1, x float64) float64 {
	t := (x - edge0) / (edge1 - edge0)
	t = math.Max(0, math.Min(1, t))
	return t * t * (3 - 2*t)
}
