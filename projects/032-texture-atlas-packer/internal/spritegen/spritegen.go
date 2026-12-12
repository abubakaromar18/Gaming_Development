// Package spritegen draws a reproducible set of test sprites, so the packer
// can be demonstrated without shipping any art. Every sprite is a simple
// shape with transparent margins (to exercise trimming), anti-aliased edges
// (to exercise semi-transparent pixels) and a vertical shade.
package spritegen

import (
	"errors"
	"fmt"
	"image"
	"image/color"
	"math"
	"math/rand/v2"
)

// shape is a named inside-test over the unit square: x and y run from -1 to 1.
type shape struct {
	name   string
	inside func(x, y float64) bool
}

var shapes = []shape{
	{"circle", func(x, y float64) bool { return x*x+y*y <= 1 }},
	{"ring", func(x, y float64) bool { d := x*x + y*y; return d <= 1 && d >= 0.36 }},
	{"diamond", func(x, y float64) bool { return math.Abs(x)+math.Abs(y) <= 1 }},
	{"box", func(x, y float64) bool {
		// Rounded rectangle: a square with its corners cut to radius 0.35.
		ax, ay := math.Max(math.Abs(x)-0.65, 0), math.Max(math.Abs(y)-0.65, 0)
		return ax*ax+ay*ay <= 0.35*0.35
	}},
	{"triangle", func(x, y float64) bool { return y <= 1 && y >= 2*math.Abs(x)-1 }},
	{"cross", func(x, y float64) bool { return math.Abs(x) <= 0.3 || math.Abs(y) <= 0.3 }},
}

// Sprite is one generated image.
type Sprite struct {
	Name  string
	Image *image.NRGBA
}

// Config bounds the generated set.
type Config struct {
	Count            int
	MinSize, MaxSize int // shape size range in pixels
	MaxMargin        int // up to this many transparent pixels on each side
}

// Validate rejects ranges that can't produce sprites.
func (c Config) Validate() error {
	switch {
	case c.Count <= 0:
		return errors.New("count must be positive")
	case c.MinSize < 2 || c.MaxSize < c.MinSize:
		return fmt.Errorf("size range %d..%d is invalid (min >= 2, max >= min)", c.MinSize, c.MaxSize)
	case c.MaxMargin < 0:
		return errors.New("margin must be >= 0")
	}
	return nil
}

// Generate draws c.Count sprites. The same rng seed always yields the same
// pixels, which keeps demo atlases and tests reproducible.
func Generate(rng *rand.Rand, c Config) ([]Sprite, error) {
	if err := c.Validate(); err != nil {
		return nil, err
	}
	out := make([]Sprite, c.Count)
	for i := range out {
		sh := shapes[rng.IntN(len(shapes))]
		w := c.MinSize + rng.IntN(c.MaxSize-c.MinSize+1)
		h := c.MinSize + rng.IntN(c.MaxSize-c.MinSize+1)
		ml, mt := rng.IntN(c.MaxMargin+1), rng.IntN(c.MaxMargin+1)
		mr, mb := rng.IntN(c.MaxMargin+1), rng.IntN(c.MaxMargin+1)
		base := hsv(rng.Float64(), 0.55+0.4*rng.Float64(), 0.75+0.25*rng.Float64())
		img := image.NewNRGBA(image.Rect(0, 0, ml+w+mr, mt+h+mb))
		draw(img, sh, image.Rect(ml, mt, ml+w, mt+h), base)
		out[i] = Sprite{Name: fmt.Sprintf("%s_%03d", sh.name, i), Image: img}
	}
	return out, nil
}

// draw rasterizes a shape into r with 4×4 supersampling for coverage-based
// anti-aliasing, shading from full colour at the top to 60% at the bottom.
func draw(img *image.NRGBA, sh shape, r image.Rectangle, base color.NRGBA) {
	const ss = 4
	w, h := float64(r.Dx()), float64(r.Dy())
	for py := r.Min.Y; py < r.Max.Y; py++ {
		for px := r.Min.X; px < r.Max.X; px++ {
			hits := 0
			for sy := range ss {
				for sx := range ss {
					x := (float64(px-r.Min.X)+(float64(sx)+0.5)/ss)/w*2 - 1
					y := (float64(py-r.Min.Y)+(float64(sy)+0.5)/ss)/h*2 - 1
					if sh.inside(x, y) {
						hits++
					}
				}
			}
			if hits == 0 {
				continue
			}
			shade := 1 - 0.4*float64(py-r.Min.Y)/h
			img.SetNRGBA(px, py, color.NRGBA{
				R: uint8(float64(base.R) * shade),
				G: uint8(float64(base.G) * shade),
				B: uint8(float64(base.B) * shade),
				A: uint8(255 * hits / (ss * ss)),
			})
		}
	}
}

// hsv converts hue, saturation, value in [0,1] to an opaque colour.
func hsv(h, s, v float64) color.NRGBA {
	i := math.Floor(h * 6)
	f := h*6 - i
	p, q, t := v*(1-s), v*(1-f*s), v*(1-(1-f)*s)
	var r, g, b float64
	switch int(i) % 6 {
	case 0:
		r, g, b = v, t, p
	case 1:
		r, g, b = q, v, p
	case 2:
		r, g, b = p, v, t
	case 3:
		r, g, b = p, q, v
	case 4:
		r, g, b = t, p, v
	default:
		r, g, b = v, p, q
	}
	return color.NRGBA{uint8(r * 255), uint8(g * 255), uint8(b * 255), 255}
}
