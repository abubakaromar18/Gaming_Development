// Command fxsheet renders a contact sheet of every transition and the
// aberration pass on the CPU, using the same math as the shaders. It needs no
// GPU or window, so it doubles as a visual regression check.
//
//	go run ./cmd/fxsheet -out docs/fxsheet.png
//
// Rows, top to bottom: fade, wipe, iris, dissolve (columns step progress from
// 0 to 1), then chromatic aberration (columns step strength from 0 to -max).
package main

import (
	"errors"
	"flag"
	"fmt"
	"image"
	"image/draw"
	"image/png"
	"io"
	"math/rand"
	"os"
	"path/filepath"

	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/ease"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/noise"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/raster"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/scene"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/transition"
)

type config struct {
	out           string
	width, height int
	cols          int
	gap           int
	seed          int64
	time          float64
	maxStrength   float64
}

func main() {
	if err := run(os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "fxsheet:", err)
		if errors.Is(err, flag.ErrHelp) {
			os.Exit(0)
		}
		os.Exit(2)
	}
}

func run(args []string, stdout io.Writer) error {
	cfg, err := parse(args)
	if err != nil {
		return err
	}
	sheet, err := render(cfg)
	if err != nil {
		return err
	}
	if err := writePNG(cfg.out, sheet); err != nil {
		return err
	}
	fmt.Fprintf(stdout, "wrote %s (%dx%d)\n", cfg.out, sheet.Bounds().Dx(), sheet.Bounds().Dy())
	return nil
}

func parse(args []string) (config, error) {
	var c config
	fs := flag.NewFlagSet("fxsheet", flag.ContinueOnError)
	fs.StringVar(&c.out, "out", "fxsheet.png", "output PNG path")
	fs.IntVar(&c.width, "w", 160, "cell width in pixels")
	fs.IntVar(&c.height, "h", 90, "cell height in pixels")
	fs.IntVar(&c.cols, "cols", 5, "columns (progress steps)")
	fs.IntVar(&c.gap, "gap", 4, "gap between cells in pixels")
	fs.Int64Var(&c.seed, "seed", 43, "dissolve noise seed")
	fs.Float64Var(&c.time, "t", 1.5, "scene animation time in seconds")
	fs.Float64Var(&c.maxStrength, "max-aberration", 10, "aberration strength in the last column, pixels")
	if err := fs.Parse(args); err != nil {
		return c, err
	}
	switch {
	case c.width < 8 || c.height < 8:
		return c, fmt.Errorf("cell size %dx%d too small (min 8x8)", c.width, c.height)
	case c.cols < 2 || c.cols > 16:
		return c, fmt.Errorf("cols %d must be in [2, 16]", c.cols)
	case c.gap < 0:
		return c, fmt.Errorf("gap %d must not be negative", c.gap)
	case !(c.maxStrength >= 0):
		return c, fmt.Errorf("max-aberration %v must not be negative", c.maxStrength)
	}
	return c, nil
}

func render(c config) (*image.RGBA, error) {
	scenes := scene.All()
	frames := make([]*image.RGBA, len(scenes))
	for i, sc := range scenes {
		frames[i] = image.NewRGBA(image.Rect(0, 0, c.width, c.height))
		raster.DrawScene(frames[i], sc, sc.Build(nil, c.time, float64(c.width), float64(c.height)))
	}
	nz, err := noise.Generate(rand.New(rand.NewSource(c.seed)), c.width, c.height, float64(c.height)/4, 4)
	if err != nil {
		return nil, err
	}

	kinds := transition.Kinds()
	rows := len(kinds) + 1
	sheet := image.NewRGBA(image.Rect(0, 0, c.cols*c.width+(c.cols+1)*c.gap, rows*c.height+(rows+1)*c.gap))
	draw.Draw(sheet, sheet.Bounds(), image.Black, image.Point{}, draw.Src)
	cell := image.NewRGBA(image.Rect(0, 0, c.width, c.height))
	place := func(row, col int) {
		at := image.Pt(c.gap+col*(c.width+c.gap), c.gap+row*(c.height+c.gap))
		draw.Draw(sheet, cell.Bounds().Add(at), cell, image.Point{}, draw.Src)
	}

	for row, k := range kinds {
		spec := transition.DefaultSpec(k)
		spec.Angle = 0.35 // a slight diagonal reads better than a flat wipe
		curve, err := ease.Get(spec.Easing)
		if err != nil {
			return nil, err
		}
		from, to := frames[row%len(frames)], frames[(row+1)%len(frames)]
		for col := 0; col < c.cols; col++ {
			raw := float64(col) / float64(c.cols-1)
			m, err := transition.NewMask(spec, curve(raw), c.width, c.height)
			if err != nil {
				return nil, err
			}
			if err := raster.Composite(cell, from, to, nz, m); err != nil {
				return nil, err
			}
			place(row, col)
		}
	}
	for col := 0; col < c.cols; col++ {
		strength := c.maxStrength * float64(col) / float64(c.cols-1)
		if err := raster.Aberrate(cell, frames[1], strength); err != nil {
			return nil, err
		}
		place(len(kinds), col)
	}
	return sheet, nil
}

// writePNG writes atomically: encode to a temp file, then rename.
func writePNG(path string, img image.Image) error {
	if dir := filepath.Dir(path); dir != "." {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return err
		}
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".fxsheet-*.png")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name()) // no-op after a successful rename
	if err := png.Encode(tmp, img); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Chmod(tmp.Name(), 0o644); err != nil { // CreateTemp uses 0600
		return err
	}
	return os.Rename(tmp.Name(), path)
}
