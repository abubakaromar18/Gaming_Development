// Package raster does the pixel work of atlas building: trimming transparent
// borders, copying sprites onto pages (rotated and extruded as needed), and
// reading them back out. It uses only the standard image package and never
// touches files.
package raster

import (
	"image"
	"image/color"
)

// Trim returns the smallest rectangle (in img's coordinates) holding every
// pixel whose alpha is above threshold (0–255). Most sprite art sits in a
// canvas with empty margins; trimming them saves atlas space, and the engine
// restores the offset from the manifest so the sprite still draws in the same
// place.
//
// A fully transparent image trims to its top-left pixel and empty is true:
// the sprite must still exist in the atlas so lookups by name succeed.
func Trim(img image.Image, threshold uint8) (r image.Rectangle, empty bool) {
	b := img.Bounds()
	minX, minY, maxX, maxY := b.Max.X, b.Max.Y, b.Min.X-1, b.Min.Y-1
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			if alpha(img.At(x, y)) > threshold {
				minX, maxX = min(minX, x), max(maxX, x)
				minY, maxY = min(minY, y), max(maxY, y)
			}
		}
	}
	if maxX < minX {
		return image.Rect(b.Min.X, b.Min.Y, b.Min.X+1, b.Min.Y+1), true
	}
	return image.Rect(minX, minY, maxX+1, maxY+1), false
}

func alpha(c color.Color) uint8 {
	_, _, _, a := c.RGBA()
	return uint8(a >> 8)
}

// Placement says where one sprite goes on a page.
type Placement struct {
	Src     image.Image
	SrcRect image.Rectangle // the (trimmed) part of Src to copy
	X, Y    int             // top-left of the sprite's pixels on the page
	Rotated bool            // store turned 90° clockwise
	Extrude int             // repeat edge pixels this many times outward
}

// Size is the on-page size: SrcRect's size, swapped when rotated.
func (p Placement) Size() (w, h int) {
	w, h = p.SrcRect.Dx(), p.SrcRect.Dy()
	if p.Rotated {
		return h, w
	}
	return w, h
}

// Draw copies p onto dst. Every destination pixel, including the extrusion
// ring, is computed by mapping back into the source and clamping to its edge:
// the clamp *is* the extrusion. Pixels are copied, not blended, so
// semi-transparent edges survive exactly.
func Draw(dst *image.NRGBA, p Placement) {
	w, h := p.Size()
	e := p.Extrude
	for py := -e; py < h+e; py++ {
		for px := -e; px < w+e; px++ {
			cx, cy := clamp(px, 0, w-1), clamp(py, 0, h-1)
			sx, sy := sourceXY(p, cx, cy)
			dst.Set(p.X+px, p.Y+py, p.Src.At(sx, sy))
		}
	}
}

// sourceXY maps an on-page offset to a source pixel. A clockwise rotation
// sends source offset (u, v) of a sprite srcH pixels tall to page offset
// (srcH-1-v, u): the top-left corner lands top-right. Inverting it gives
// u = py, v = srcH-1-px.
func sourceXY(p Placement, px, py int) (int, int) {
	if !p.Rotated {
		return p.SrcRect.Min.X + px, p.SrcRect.Min.Y + py
	}
	srcH := p.SrcRect.Dy()
	return p.SrcRect.Min.X + py, p.SrcRect.Min.Y + srcH - 1 - px
}

func clamp(v, lo, hi int) int { return max(lo, min(v, hi)) }

// Extract reads a sprite back off a page, undoing the rotation. It is what an
// engine's sprite lookup does, and the verifier uses it to prove a round trip.
// rect is the on-page rectangle; the result has the sprite's original
// orientation and starts at (0,0).
func Extract(page image.Image, rect image.Rectangle, rotated bool) *image.NRGBA {
	w, h := rect.Dx(), rect.Dy()
	if rotated {
		w, h = h, w
	}
	out := image.NewNRGBA(image.Rect(0, 0, w, h))
	for v := 0; v < h; v++ {
		for u := 0; u < w; u++ {
			px, py := u, v
			if rotated {
				// Source (u, v) of a sprite h pixels tall lives at page (h-1-v, u).
				px, py = h-1-v, u
			}
			out.Set(u, v, page.At(rect.Min.X+px, rect.Min.Y+py))
		}
	}
	return out
}

// Mismatch describes the first differing pixel between two images.
type Mismatch struct {
	X, Y      int
	Want, Got color.NRGBA
}

// Compare checks that got (starting at its own Min) matches want's region
// wantRect pixel for pixel in non-premultiplied RGBA. Fully transparent pixels
// compare equal regardless of their colour channels, since PNG encoders are
// free to discard them.
func Compare(want image.Image, wantRect image.Rectangle, got image.Image) (Mismatch, bool) {
	gb := got.Bounds()
	if gb.Dx() != wantRect.Dx() || gb.Dy() != wantRect.Dy() {
		return Mismatch{X: -1, Y: -1}, false
	}
	for y := 0; y < wantRect.Dy(); y++ {
		for x := 0; x < wantRect.Dx(); x++ {
			a := color.NRGBAModel.Convert(want.At(wantRect.Min.X+x, wantRect.Min.Y+y)).(color.NRGBA)
			b := color.NRGBAModel.Convert(got.At(gb.Min.X+x, gb.Min.Y+y)).(color.NRGBA)
			if a != b && !(a.A == 0 && b.A == 0) {
				return Mismatch{X: x, Y: y, Want: a, Got: b}, false
			}
		}
	}
	return Mismatch{}, true
}
