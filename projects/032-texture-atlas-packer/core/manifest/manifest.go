// Package manifest defines the JSON file an engine loads next to the atlas
// pages to find each sprite by name. The format follows the widely used
// "JSON hash" layout of sprite-sheet tools (frame, rotated, trimmed,
// spriteSourceSize, sourceSize) with one difference: atlases can span several
// pages, so every frame names its page.
package manifest

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
)

// Version is bumped whenever the format changes incompatibly.
const Version = 1

// Rect is a pixel rectangle.
type Rect struct {
	X int `json:"x"`
	Y int `json:"y"`
	W int `json:"w"`
	H int `json:"h"`
}

// Size is a pixel size.
type Size struct {
	W int `json:"w"`
	H int `json:"h"`
}

// Frame locates one sprite.
type Frame struct {
	Page int `json:"page"`
	// Frame is the sprite's rectangle on the page. When Rotated is true the
	// pixels are stored turned 90° clockwise, so Frame.W is the sprite height.
	Frame   Rect `json:"frame"`
	Rotated bool `json:"rotated"`
	// Trimmed is true when transparent margins were cut away.
	Trimmed bool `json:"trimmed"`
	// SpriteSourceSize is where the stored pixels sit inside the original
	// canvas; the engine adds X, Y as a draw offset to keep pivots stable.
	SpriteSourceSize Rect `json:"spriteSourceSize"`
	SourceSize       Size `json:"sourceSize"`
}

// Page is one atlas texture.
type Page struct {
	Image string `json:"image"`
	Size  Size   `json:"size"`
}

// Meta records how the atlas was built, so builds are reproducible and a
// loader can reject an atlas made for a different filtering setup.
type Meta struct {
	App        string  `json:"app"`
	Version    int     `json:"version"`
	Format     string  `json:"format"`
	Heuristic  string  `json:"heuristic"`
	Sort       string  `json:"sort"`
	Padding    int     `json:"padding"`
	Border     int     `json:"border"`
	Extrude    int     `json:"extrude"`
	Rotation   bool    `json:"rotation"`
	PowerOfTwo bool    `json:"powerOfTwo"`
	Occupancy  float64 `json:"occupancy"`
}

// Manifest is the whole file. Frames is a map so engines can look sprites up
// by name; encoding/json writes map keys sorted, so output is deterministic.
type Manifest struct {
	Meta   Meta             `json:"meta"`
	Pages  []Page           `json:"pages"`
	Frames map[string]Frame `json:"frames"`
}

// ErrInvalid wraps every validation failure.
var ErrInvalid = errors.New("invalid atlas manifest")

// Validate checks internal consistency: versions, page references, frames
// inside their pages, and trim rectangles inside their source canvases.
func (m Manifest) Validate() error {
	var errs []error
	fail := func(format string, args ...any) {
		errs = append(errs, fmt.Errorf("%w: "+format, append([]any{ErrInvalid}, args...)...))
	}
	if m.Meta.Version != Version {
		fail("version %d, want %d", m.Meta.Version, Version)
	}
	if len(m.Pages) == 0 {
		fail("no pages")
	}
	for i, p := range m.Pages {
		if p.Image == "" || p.Size.W <= 0 || p.Size.H <= 0 {
			fail("page %d has image %q and size %d×%d", i, p.Image, p.Size.W, p.Size.H)
		}
	}
	for name, f := range m.Frames {
		if f.Page < 0 || f.Page >= len(m.Pages) {
			fail("frame %q references page %d of %d", name, f.Page, len(m.Pages))
			continue
		}
		pg := m.Pages[f.Page].Size
		r := f.Frame
		if r.W <= 0 || r.H <= 0 || r.X < 0 || r.Y < 0 || r.X+r.W > pg.W || r.Y+r.H > pg.H {
			fail("frame %q rect %+v outside %d×%d page", name, r, pg.W, pg.H)
		}
		w, h := r.W, r.H
		if f.Rotated {
			w, h = h, w
		}
		s := f.SpriteSourceSize
		if s.W != w || s.H != h {
			fail("frame %q stores %d×%d but spriteSourceSize is %d×%d", name, w, h, s.W, s.H)
		}
		if s.X < 0 || s.Y < 0 || s.X+s.W > f.SourceSize.W || s.Y+s.H > f.SourceSize.H {
			fail("frame %q spriteSourceSize %+v outside source %d×%d", name, s, f.SourceSize.W, f.SourceSize.H)
		}
	}
	return errors.Join(errs...)
}

// Encode validates m and writes it as indented JSON.
func Encode(w io.Writer, m Manifest) error {
	if err := m.Validate(); err != nil {
		return err
	}
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	return enc.Encode(m)
}

// Decode reads and validates a manifest, rejecting unknown fields so typos in
// hand-edited files don't pass silently.
func Decode(r io.Reader) (Manifest, error) {
	var m Manifest
	dec := json.NewDecoder(r)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&m); err != nil {
		return Manifest{}, fmt.Errorf("decode atlas manifest: %w", err)
	}
	if err := m.Validate(); err != nil {
		return Manifest{}, err
	}
	return m, nil
}
