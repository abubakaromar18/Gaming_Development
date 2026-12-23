// Package noise generates the dissolve texture: fractal value noise baked into
// a greyscale image from an injected, seeded RNG.
//
// The dissolve shader reveals each pixel when the transition front passes its
// noise value, so the texture *is* the reveal order. Two properties matter:
// it must be reproducible (same seed, same dissolve, which tests and replays
// rely on) and it must span the full 0..255 range, otherwise the dissolve
// would appear to stall at the start or end while the front crosses values no
// pixel has.
package noise

import (
	"fmt"
	"image"
	"math"
	"math/rand"
)

// Generate returns a width×height noise image. cell is the size in pixels of
// the coarsest lattice; each of the octaves halves it and its amplitude, which
// adds finer, fainter detail ("fractal Brownian motion").
func Generate(rng *rand.Rand, width, height int, cell float64, octaves int) (*image.Gray, error) {
	switch {
	case rng == nil:
		return nil, fmt.Errorf("noise: rng is required")
	case width <= 0 || height <= 0:
		return nil, fmt.Errorf("noise: size %dx%d must be positive", width, height)
	case !(cell >= 1) || math.IsInf(cell, 0):
		return nil, fmt.Errorf("noise: cell size %v must be at least 1 pixel", cell)
	case octaves < 1 || octaves > 8:
		return nil, fmt.Errorf("noise: octaves %d must be in [1, 8]", octaves)
	}

	sum := make([]float64, width*height)
	amp := 1.0
	size := cell
	for o := 0; o < octaves; o++ {
		layer := newLattice(rng, width, height, size)
		for y := 0; y < height; y++ {
			for x := 0; x < width; x++ {
				sum[y*width+x] += amp * layer.at((float64(x)+0.5)/size, (float64(y)+0.5)/size)
			}
		}
		amp /= 2
		size = math.Max(1, size/2)
	}
	return normalize(sum, width, height), nil
}

// lattice holds random values at integer grid points.
type lattice struct {
	w      int
	values []float64
}

func newLattice(rng *rand.Rand, width, height int, size float64) lattice {
	w := int(math.Ceil(float64(width)/size)) + 2
	h := int(math.Ceil(float64(height)/size)) + 2
	l := lattice{w: w, values: make([]float64, w*h)}
	for i := range l.values {
		l.values[i] = rng.Float64()
	}
	return l
}

// at bilinearly interpolates the lattice with a smoothstep fade, which hides
// the grid's straight lines better than plain linear interpolation.
func (l lattice) at(x, y float64) float64 {
	x0, y0 := int(x), int(y)
	fx, fy := fade(x-float64(x0)), fade(y-float64(y0))
	v := func(ix, iy int) float64 { return l.values[iy*l.w+ix] }
	top := v(x0, y0) + (v(x0+1, y0)-v(x0, y0))*fx
	bottom := v(x0, y0+1) + (v(x0+1, y0+1)-v(x0, y0+1))*fx
	return top + (bottom-top)*fy
}

func fade(t float64) float64 { return t * t * (3 - 2*t) }

// normalize stretches the values to cover 0..255 exactly.
func normalize(sum []float64, width, height int) *image.Gray {
	lo, hi := math.Inf(1), math.Inf(-1)
	for _, v := range sum {
		lo, hi = math.Min(lo, v), math.Max(hi, v)
	}
	img := image.NewGray(image.Rect(0, 0, width, height))
	if hi == lo {
		return img // a single value: everything dissolves at once
	}
	for i, v := range sum {
		img.Pix[i] = uint8(math.Round((v - lo) / (hi - lo) * 255))
	}
	return img
}
