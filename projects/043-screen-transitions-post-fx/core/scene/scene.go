// Package scene defines the three procedurally drawn demo scenes as plain
// lists of shapes. A scene is a pure function of time and screen size, so the
// Ebitengine front end and the CPU rasteriser draw exactly the same picture,
// and transitions always have two genuinely different images to blend.
package scene

import (
	"image/color"
	"math"
)

// ShapeKind is the primitive a Shape draws.
type ShapeKind int

const (
	// Rect fills X, Y, W, H.
	Rect ShapeKind = iota
	// Circle fills a disc of radius R centred on X, Y.
	Circle
)

// Shape is one filled primitive in screen pixels.
type Shape struct {
	Kind       ShapeKind
	X, Y, W, H float64
	R          float64
	Color      color.RGBA
}

// Scene is a named, animated picture.
type Scene struct {
	Name       string
	Background color.RGBA
	// Build appends the scene's shapes at time t (seconds) to dst and returns
	// it, so callers can reuse one slice every frame.
	Build func(dst []Shape, t, w, h float64) []Shape
}

// All returns the demo scenes in presentation order.
func All() []Scene {
	return []Scene{
		{Name: "dawn hills", Background: rgb(0x2b, 0x1d, 0x4e), Build: dawn},
		{Name: "night city", Background: rgb(0x0b, 0x10, 0x26), Build: city},
		{Name: "reef", Background: rgb(0x05, 0x4a, 0x5c), Build: reef},
	}
}

func rgb(r, g, b uint8) color.RGBA { return color.RGBA{r, g, b, 0xff} }

func lerp(a, b color.RGBA, t float64) color.RGBA {
	m := func(x, y uint8) uint8 { return uint8(math.Round(float64(x) + (float64(y)-float64(x))*t)) }
	return color.RGBA{m(a.R, b.R), m(a.G, b.G), m(a.B, b.B), 0xff}
}

// hash is a small integer hash (lowbias32) for stable "random" layout: the
// scenes must look identical every run without needing an RNG.
func hash(x uint32) uint32 {
	x ^= x >> 16
	x *= 0x7feb352d
	x ^= x >> 15
	x *= 0x846ca68b
	x ^= x >> 16
	return x
}

func unit(x uint32) float64 { return float64(hash(x)) / float64(math.MaxUint32) }

func rect(x, y, w, h float64, c color.RGBA) Shape {
	return Shape{Kind: Rect, X: x, Y: y, W: w, H: h, Color: c}
}

func circle(x, y, r float64, c color.RGBA) Shape {
	return Shape{Kind: Circle, X: x, Y: y, R: r, Color: c}
}

// dawn: banded gradient sky, a slowly bobbing sun, three layers of hills.
func dawn(dst []Shape, t, w, h float64) []Shape {
	top, horizon := rgb(0x2b, 0x1d, 0x4e), rgb(0xf6, 0x9e, 0x5b)
	const bands = 12
	for i := 0; i < bands; i++ {
		y := h * 0.7 * float64(i) / bands
		dst = append(dst, rect(0, y, w, h*0.7/bands+1, lerp(top, horizon, float64(i)/(bands-1))))
	}
	dst = append(dst,
		circle(w*0.68, h*(0.5+0.03*math.Sin(t*0.8)), h*0.14, rgb(0xff, 0xe0, 0x8a)),
		rect(0, h*0.7, w, h*0.3, rgb(0x3d, 0x6b, 0x3a)),
	)
	hills := []struct {
		x, y, r float64
		c       color.RGBA
	}{
		{0.15, 1.05, 0.55, rgb(0x5b, 0x8c, 0x4a)},
		{0.75, 1.15, 0.65, rgb(0x4a, 0x7c, 0x42)},
		{0.45, 1.25, 0.6, rgb(0x2f, 0x55, 0x2d)},
	}
	for _, hl := range hills {
		dst = append(dst, circle(w*hl.x, h*hl.y, h*hl.r, hl.c))
	}
	return dst
}

// city: moon, skyline from a hash, windows that flicker twice a second.
func city(dst []Shape, t, w, h float64) []Shape {
	dst = append(dst, circle(w*0.2, h*0.22, h*0.09, rgb(0xe8, 0xec, 0xf5)))
	tick := uint32(t * 2)
	x := 0.0
	for i := uint32(0); x < w; i++ {
		bw := w * (0.06 + 0.05*unit(i*3+1))
		bh := h * (0.25 + 0.45*unit(i*3+2))
		shade := lerp(rgb(0x1a, 0x22, 0x44), rgb(0x2c, 0x36, 0x60), unit(i*3+3))
		dst = append(dst, rect(x, h-bh, bw-2, bh, shade))
		const win = 4.0
		for wy := h - bh + 6; wy < h-8; wy += 10 {
			for wx := x + 4; wx < x+bw-8; wx += 8 {
				if unit(uint32(wx)*31+uint32(wy)*17+tick*7) > 0.55 {
					dst = append(dst, rect(wx, wy, win, win, rgb(0xff, 0xd2, 0x6e)))
				}
			}
		}
		x += bw
	}
	return dst
}

// reef: a bobbing checkerboard sea floor and rising bubbles.
func reef(dst []Shape, t, w, h float64) []Shape {
	tile := h / 9
	a, b := rgb(0x0e, 0x6e, 0x7e), rgb(0x10, 0x84, 0x8c)
	for row := 0; float64(row)*tile < h; row++ {
		for col := 0; float64(col)*tile < w; col++ {
			if (row+col)%2 == 0 {
				continue
			}
			s := tile * (0.75 + 0.2*math.Sin(t*1.5+float64(row+col)*0.6))
			cx, cy := (float64(col)+0.5)*tile, (float64(row)+0.5)*tile
			dst = append(dst, rect(cx-s/2, cy-s/2, s, s, lerp(a, b, float64(row)/9)))
		}
	}
	for i := uint32(0); i < 18; i++ {
		speed := h * (0.15 + 0.2*unit(i*5+1))
		y := h + 10 - math.Mod(t*speed+unit(i*5+2)*h, h+20)
		x := w*unit(i*5+3) + 6*math.Sin(t*2+float64(i))
		dst = append(dst, circle(x, y, h*(0.006+0.014*unit(i*5+4)), rgb(0xc8, 0xf4, 0xf0)))
	}
	dst = append(dst, rect(0, h*0.88, w, h*0.12, rgb(0xe0, 0xc8, 0x8c)))
	return dst
}
