// Package pipeline builds a complete atlas from in-memory images: trim,
// pack, draw pages, describe them in a manifest. It is the whole tool minus
// the file system, so it can be tested end to end without touching disk.
package pipeline

import (
	"errors"
	"fmt"
	"image"
	"math"
	"sort"

	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/atlas"
	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/manifest"
	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/raster"
)

// Source is one input sprite.
type Source struct {
	Name  string
	Image image.Image
}

// Config controls a build.
type Config struct {
	Layout atlas.Options
	// Auto ignores Layout.Heuristic and Layout.Sort and tries every
	// combination, keeping the one with the fewest pages and least area.
	Auto bool
	// Trim cuts away pixels with alpha <= AlphaThreshold around each sprite.
	Trim           bool
	AlphaThreshold uint8
	// PageName formats page file names from the page index, e.g. "atlas-%d.png".
	PageName string
}

// DefaultConfig trims, auto-tunes and names pages atlas-N.png.
func DefaultConfig() Config {
	return Config{Layout: atlas.DefaultOptions(), Auto: true, Trim: true, PageName: "atlas-%d.png"}
}

// Result is a built atlas: page images in page order and the manifest
// describing them.
type Result struct {
	Pages    []*image.NRGBA
	Manifest manifest.Manifest
	Stats    atlas.Stats
	Options  atlas.Options // the options actually used (resolved when Auto)
}

// ErrNoSprites is returned when Build gets an empty input.
var ErrNoSprites = errors.New("no sprites to pack")

// Build runs the whole pipeline.
func Build(sources []Source, cfg Config) (Result, error) {
	if len(sources) == 0 {
		return Result{}, ErrNoSprites
	}
	if cfg.PageName == "" {
		return Result{}, errors.New("page name pattern is empty")
	}

	// 1. Trim each sprite to its visible pixels.
	sprites, trims, err := Measure(sources, cfg.Trim, cfg.AlphaThreshold)
	if err != nil {
		return Result{}, err
	}

	// 2. Lay the trimmed rectangles out on pages.
	opt := cfg.Layout
	var layout atlas.Layout
	if cfg.Auto {
		best, err := atlas.PackBest(sprites, opt)
		if err != nil {
			return Result{}, err
		}
		layout, opt = best.Layout, best.Options
	} else {
		if layout, err = atlas.Pack(sprites, opt); err != nil {
			return Result{}, err
		}
	}

	// 3. Draw the pixels.
	pages := make([]*image.NRGBA, len(layout.Pages))
	for i, p := range layout.Pages {
		pages[i] = image.NewNRGBA(image.Rect(0, 0, p.Width, p.Height))
	}
	for i, f := range layout.Frames {
		raster.Draw(pages[f.Page], raster.Placement{
			Src: sources[i].Image, SrcRect: trims[i],
			X: f.X, Y: f.Y, Rotated: f.Rotated, Extrude: opt.Extrude,
		})
	}

	// 4. Describe it.
	stats := layout.Stats()
	m := manifest.Manifest{
		Meta: manifest.Meta{
			App: "atlaspack", Version: manifest.Version, Format: "RGBA8888",
			Heuristic: opt.Heuristic.String(), Sort: opt.Sort.String(),
			Padding: opt.Padding, Border: opt.Border, Extrude: opt.Extrude,
			Rotation: opt.AllowRotate, PowerOfTwo: opt.PowerOfTwo,
			Occupancy: math.Round(stats.Occupancy*1e4) / 1e4,
		},
		Pages:  make([]manifest.Page, len(layout.Pages)),
		Frames: make(map[string]manifest.Frame, len(layout.Frames)),
	}
	for i, p := range layout.Pages {
		m.Pages[i] = manifest.Page{Image: fmt.Sprintf(cfg.PageName, i), Size: manifest.Size{W: p.Width, H: p.Height}}
	}
	for i, f := range layout.Frames {
		b, t := sources[i].Image.Bounds(), trims[i]
		m.Frames[f.Name] = manifest.Frame{
			Page:             f.Page,
			Frame:            manifest.Rect{X: f.X, Y: f.Y, W: f.W, H: f.H},
			Rotated:          f.Rotated,
			Trimmed:          t != b,
			SpriteSourceSize: manifest.Rect{X: t.Min.X - b.Min.X, Y: t.Min.Y - b.Min.Y, W: t.Dx(), H: t.Dy()},
			SourceSize:       manifest.Size{W: b.Dx(), H: b.Dy()},
		}
	}
	if err := m.Validate(); err != nil {
		return Result{}, fmt.Errorf("built an inconsistent manifest: %w", err)
	}
	return Result{Pages: pages, Manifest: m, Stats: stats, Options: opt}, nil
}

// Measure returns the size each source will occupy in the atlas and the
// region of its image that will be copied: the trimmed bounds when trim is
// set, otherwise the whole image.
func Measure(sources []Source, trim bool, alphaThreshold uint8) ([]atlas.Sprite, []image.Rectangle, error) {
	sprites := make([]atlas.Sprite, len(sources))
	regions := make([]image.Rectangle, len(sources))
	for i, s := range sources {
		if s.Image == nil {
			return nil, nil, fmt.Errorf("sprite %q has no image", s.Name)
		}
		r := s.Image.Bounds()
		if trim {
			r, _ = raster.Trim(s.Image, alphaThreshold)
		}
		regions[i] = r
		sprites[i] = atlas.Sprite{Name: s.Name, W: r.Dx(), H: r.Dy()}
	}
	return sprites, regions, nil
}

// Verify proves an atlas reproduces its sources: every source has a frame,
// every frame has a source, and every sprite read back off its page matches
// the source's trimmed region pixel for pixel. pages must be in manifest page
// order. It reports every problem, not just the first.
func Verify(sources []Source, m manifest.Manifest, pages []image.Image) error {
	if err := m.Validate(); err != nil {
		return err
	}
	if len(pages) != len(m.Pages) {
		return fmt.Errorf("manifest lists %d pages, got %d images", len(m.Pages), len(pages))
	}
	var errs []error
	for i, p := range pages {
		want := m.Pages[i].Size
		if b := p.Bounds(); b.Dx() != want.W || b.Dy() != want.H {
			errs = append(errs, fmt.Errorf("page %d is %d×%d, manifest says %d×%d", i, b.Dx(), b.Dy(), want.W, want.H))
		}
	}
	if len(errs) > 0 {
		return errors.Join(errs...)
	}

	seen := make(map[string]bool, len(sources))
	for _, s := range sources {
		seen[s.Name] = true
		f, ok := m.Frames[s.Name]
		if !ok {
			errs = append(errs, fmt.Errorf("sprite %q is missing from the atlas", s.Name))
			continue
		}
		b := s.Image.Bounds()
		if f.SourceSize != (manifest.Size{W: b.Dx(), H: b.Dy()}) {
			errs = append(errs, fmt.Errorf("sprite %q is %d×%d but the atlas recorded %d×%d", s.Name, b.Dx(), b.Dy(), f.SourceSize.W, f.SourceSize.H))
			continue
		}
		ss := f.SpriteSourceSize
		region := image.Rect(b.Min.X+ss.X, b.Min.Y+ss.Y, b.Min.X+ss.X+ss.W, b.Min.Y+ss.Y+ss.H)
		r := f.Frame
		got := raster.Extract(pages[f.Page], image.Rect(r.X, r.Y, r.X+r.W, r.Y+r.H), f.Rotated)
		if mm, ok := raster.Compare(s.Image, region, got); !ok {
			errs = append(errs, fmt.Errorf("sprite %q differs at (%d,%d): want %v, got %v", s.Name, mm.X, mm.Y, mm.Want, mm.Got))
		}
	}
	var extra []string
	for name := range m.Frames {
		if !seen[name] {
			extra = append(extra, name)
		}
	}
	sort.Strings(extra) // map order is random; keep the report stable
	for _, name := range extra {
		errs = append(errs, fmt.Errorf("atlas frame %q has no source sprite", name))
	}
	return errors.Join(errs...)
}
