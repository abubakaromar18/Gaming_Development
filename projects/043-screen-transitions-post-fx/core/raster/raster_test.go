package raster

import (
	"bytes"
	"image"
	"image/color"
	"math/rand"
	"testing"

	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/noise"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/scene"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/transition"
)

const w, h = 64, 36

func render(i int) *image.RGBA {
	sc := scene.All()[i]
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	DrawScene(img, sc, sc.Build(nil, 1, w, h))
	return img
}

func testNoise(t *testing.T) *image.Gray {
	t.Helper()
	n, err := noise.Generate(rand.New(rand.NewSource(43)), w, h, 8, 3)
	if err != nil {
		t.Fatal(err)
	}
	return n
}

func compose(t *testing.T, k transition.Kind, p float64) *image.RGBA {
	t.Helper()
	m, err := transition.NewMask(transition.DefaultSpec(k), p, w, h)
	if err != nil {
		t.Fatal(err)
	}
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	if err := Composite(dst, render(0), render(1), testNoise(t), m); err != nil {
		t.Fatal(err)
	}
	return dst
}

func TestCompositeEndpointsAreExactlyTheScenes(t *testing.T) {
	from, to := render(0), render(1)
	for _, k := range transition.Kinds() {
		if !bytes.Equal(compose(t, k, 0).Pix, from.Pix) {
			t.Errorf("%s at 0 is not the old scene", k)
		}
		if !bytes.Equal(compose(t, k, 1).Pix, to.Pix) {
			t.Errorf("%s at 1 is not the new scene", k)
		}
	}
}

func TestCompositeMidwayShowsBothScenes(t *testing.T) {
	from, to := render(0), render(1)
	for _, k := range transition.Kinds()[1:] { // shaped kinds: some pixels old, some new
		mid := compose(t, k, 0.5)
		var old, nu int
		for i := 0; i < len(mid.Pix); i += 4 {
			switch {
			case bytes.Equal(mid.Pix[i:i+4], from.Pix[i:i+4]):
				old++
			case bytes.Equal(mid.Pix[i:i+4], to.Pix[i:i+4]):
				nu++
			}
		}
		if old < w*h/10 || nu < w*h/10 {
			t.Errorf("%s midway: %d old and %d new pixels of %d", k, old, nu, w*h)
		}
	}
}

func TestDissolveGlowBrightensTheEdge(t *testing.T) {
	mid, from, to := compose(t, transition.Dissolve, 0.5), render(0), render(1)
	brighter := 0
	for i := 0; i < len(mid.Pix); i += 4 {
		if int(mid.Pix[i]) > int(max(from.Pix[i], to.Pix[i]))+20 {
			brighter++
		}
	}
	if brighter == 0 {
		t.Fatal("no glowing pixels at the dissolve front")
	}
}

func TestCompositeChecksInputs(t *testing.T) {
	m, _ := transition.NewMask(transition.DefaultSpec(transition.Dissolve), 0.5, w, h)
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	if err := Composite(dst, render(0), render(1), nil, m); err == nil {
		t.Error("dissolve without noise accepted")
	}
	small := image.NewRGBA(image.Rect(0, 0, 8, 8))
	if err := Composite(dst, small, render(1), testNoise(t), m); err == nil {
		t.Error("size mismatch accepted")
	}
}

func TestAberration(t *testing.T) {
	src := render(1)
	dst := image.NewRGBA(src.Bounds())
	if err := Aberrate(dst, src, 0); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(dst.Pix, src.Pix) {
		t.Fatal("strength 0 must be the identity")
	}
	_ = Aberrate(dst, src, 6)
	changed := 0
	for i := 0; i < len(dst.Pix); i += 4 {
		if dst.Pix[i+1] != src.Pix[i+1] || dst.Pix[i+3] != src.Pix[i+3] {
			t.Fatal("green and alpha must be sampled in place")
		}
		if dst.Pix[i] != src.Pix[i] || dst.Pix[i+2] != src.Pix[i+2] {
			changed++
		}
	}
	if changed == 0 {
		t.Fatal("aberration changed nothing")
	}
	if err := Aberrate(src, src, 1); err == nil {
		t.Error("in-place aberration accepted")
	}
}

func TestAberrationSplitsAWhiteDotIntoColours(t *testing.T) {
	// A white pixel near the right edge on black: red samples outward (from
	// the right), blue inward, so the red copy appears to its left and the blue
	// copy to its right, the familiar fringe.
	src := image.NewRGBA(image.Rect(0, 0, 41, 21))
	fill(src, src.Bounds(), color.RGBA{A: 255})
	src.SetRGBA(35, 10, color.RGBA{255, 255, 255, 255})
	dst := image.NewRGBA(src.Bounds())
	_ = Aberrate(dst, src, 3)
	var redX, blueX []int
	for x := 0; x < 41; x++ {
		c := dst.RGBAAt(x, 10)
		if c.R == 255 {
			redX = append(redX, x)
		}
		if c.B == 255 {
			blueX = append(blueX, x)
		}
	}
	if len(redX) != 1 || len(blueX) != 1 || redX[0] >= 35 || blueX[0] <= 35 {
		t.Fatalf("red at %v, blue at %v; want red left of 35 and blue right", redX, blueX)
	}
}

func TestDrawSceneFillsShapes(t *testing.T) {
	sc := scene.Scene{Background: color.RGBA{A: 255}}
	img := image.NewRGBA(image.Rect(0, 0, 10, 10))
	red := color.RGBA{255, 0, 0, 255}
	DrawScene(img, sc, []scene.Shape{
		{Kind: scene.Rect, X: 1, Y: 1, W: 2, H: 2, Color: red},
		{Kind: scene.Circle, X: 7, Y: 7, R: 1.5, Color: red},
		{Kind: scene.Rect, X: -5, Y: 8, W: 100, H: 100, Color: red}, // clipped
	})
	for _, p := range []image.Point{{1, 1}, {2, 2}, {7, 7}, {6, 6}, {0, 9}, {9, 9}} {
		if img.RGBAAt(p.X, p.Y) != red {
			t.Errorf("%v not filled", p)
		}
	}
	for _, p := range []image.Point{{0, 0}, {3, 3}, {4, 6}, {9, 5}} {
		if img.RGBAAt(p.X, p.Y) == red {
			t.Errorf("%v filled", p)
		}
	}
}
