// Package raster is a small CPU reference renderer: it draws scenes, applies
// transition masks and chromatic aberration to image.RGBA buffers using the
// same math as the Kage shaders. It exists so the effects can be tested and
// previewed (cmd/fxsheet) without a GPU or a window.
package raster

import (
	"fmt"
	"image"
	"image/color"
	"math"

	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/postfx"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/scene"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/transition"
)

// DrawScene clears dst to the scene background and fills its shapes. A pixel
// is covered when its centre is inside the shape (hard edges, no AA).
func DrawScene(dst *image.RGBA, sc scene.Scene, shapes []scene.Shape) {
	b := dst.Bounds()
	fill(dst, b, sc.Background)
	for _, s := range shapes {
		switch s.Kind {
		case scene.Rect:
			r := image.Rect(
				int(math.Round(s.X)), int(math.Round(s.Y)),
				int(math.Round(s.X+s.W)), int(math.Round(s.Y+s.H)),
			).Intersect(b)
			fill(dst, r, s.Color)
		case scene.Circle:
			r := image.Rect(
				int(math.Floor(s.X-s.R)), int(math.Floor(s.Y-s.R)),
				int(math.Ceil(s.X+s.R)), int(math.Ceil(s.Y+s.R)),
			).Intersect(b)
			for y := r.Min.Y; y < r.Max.Y; y++ {
				for x := r.Min.X; x < r.Max.X; x++ {
					if math.Hypot(float64(x)+0.5-s.X, float64(y)+0.5-s.Y) <= s.R {
						dst.SetRGBA(x, y, s.Color)
					}
				}
			}
		}
	}
}

func fill(dst *image.RGBA, r image.Rectangle, c color.RGBA) {
	for y := r.Min.Y; y < r.Max.Y; y++ {
		for x := r.Min.X; x < r.Max.X; x++ {
			dst.SetRGBA(x, y, c)
		}
	}
}

// Composite writes the transition frame described by m into dst, blending
// from (old scene) and to (new scene). noise is required for Dissolve.
// All images must share dst's bounds.
func Composite(dst, from, to *image.RGBA, noise *image.Gray, m transition.Mask) error {
	b := dst.Bounds()
	if from.Bounds() != b || to.Bounds() != b {
		return fmt.Errorf("raster: scene sizes %v and %v differ from target %v", from.Bounds(), to.Bounds(), b)
	}
	if m.NeedsNoise() && (noise == nil || noise.Bounds() != b) {
		return fmt.Errorf("raster: %s needs a noise image the size of the target %v", m.Kind, b)
	}
	w, h := float64(b.Dx()), float64(b.Dy())
	glowRGB := [3]float64{m.EdgeColor[0] * m.EdgeColor[3], m.EdgeColor[1] * m.EdgeColor[3], m.EdgeColor[2] * m.EdgeColor[3]}
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			n := 0.0
			if m.NeedsNoise() {
				n = float64(noise.GrayAt(x, y).Y) / 255
			}
			// Pixel centres, exactly as the shader sees srcPos.
			weight, glow := m.At((float64(x-b.Min.X)+0.5)/w, (float64(y-b.Min.Y)+0.5)/h, n)
			a, c := from.RGBAAt(x, y), to.RGBAAt(x, y)
			mix := func(p, q uint8, g float64) uint8 {
				v := float64(p) + (float64(q)-float64(p))*weight + g*255
				return uint8(math.Round(math.Max(0, math.Min(255, v))))
			}
			dst.SetRGBA(x, y, color.RGBA{
				R: mix(a.R, c.R, glow*glowRGB[0]),
				G: mix(a.G, c.G, glow*glowRGB[1]),
				B: mix(a.B, c.B, glow*glowRGB[2]),
				A: mix(a.A, c.A, 0),
			})
		}
	}
	return nil
}

// Aberrate writes src into dst with chromatic aberration of the given
// strength in pixels: red from outward, blue from inward, green in place.
// Samples are clamped to the image, like a clamp-to-edge texture.
func Aberrate(dst, src *image.RGBA, strength float64) error {
	b := dst.Bounds()
	if src.Bounds() != b {
		return fmt.Errorf("raster: source %v differs from target %v", src.Bounds(), b)
	}
	if dst == src {
		return fmt.Errorf("raster: aberration cannot run in place")
	}
	at := func(px, py float64) color.RGBA {
		x := min(max(int(math.Floor(px)), b.Min.X), b.Max.X-1)
		y := min(max(int(math.Floor(py)), b.Min.Y), b.Max.Y-1)
		return src.RGBAAt(x, y)
	}
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			cx, cy := float64(x)+0.5, float64(y)+0.5
			dx, dy := postfx.Offset(cx-float64(b.Min.X), cy-float64(b.Min.Y), b.Dx(), b.Dy(), strength)
			g := src.RGBAAt(x, y)
			dst.SetRGBA(x, y, color.RGBA{R: at(cx+dx, cy+dy).R, G: g.G, B: at(cx-dx, cy-dy).B, A: g.A})
		}
	}
	return nil
}
