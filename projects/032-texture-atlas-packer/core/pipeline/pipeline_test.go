package pipeline

import (
	"errors"
	"fmt"
	"image"
	"image/color"
	"strings"
	"testing"

	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/atlas"
	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/maxrects"
)

// blob makes a sprite with a margin of transparent pixels around a block of
// unique colours, so trimming and rotation are both observable.
func blob(name string, w, h, margin int) Source {
	img := image.NewNRGBA(image.Rect(0, 0, w+2*margin, h+2*margin))
	for y := range h {
		for x := range w {
			img.SetNRGBA(margin+x, margin+y, color.NRGBA{uint8(x * 7), uint8(y * 11), uint8(len(name)), 255})
		}
	}
	return Source{Name: name, Image: img}
}

func sources(n int) []Source {
	out := make([]Source, n)
	for i := range out {
		out[i] = blob(fmt.Sprintf("sprite_%02d", i), 4+(i*7)%29, 3+(i*13)%23, i%4)
	}
	return out
}

func asImages(pages []*image.NRGBA) []image.Image {
	out := make([]image.Image, len(pages))
	for i, p := range pages {
		out[i] = p
	}
	return out
}

func TestBuildAndVerifyRoundTrip(t *testing.T) {
	src := sources(60)
	for _, extrude := range []int{0, 2} {
		cfg := DefaultConfig()
		cfg.Layout.MaxWidth, cfg.Layout.MaxHeight = 128, 128 // force several pages
		cfg.Layout.Extrude = extrude
		res, err := Build(src, cfg)
		if err != nil {
			t.Fatal(err)
		}
		if len(res.Pages) < 2 {
			t.Fatalf("expected multiple pages at 128², got %d", len(res.Pages))
		}
		if err := Verify(src, res.Manifest, asImages(res.Pages)); err != nil {
			t.Fatalf("extrude=%d: %v", extrude, err)
		}
	}
}

func TestTrimRecordsOffsets(t *testing.T) {
	res, err := Build([]Source{blob("coin", 10, 6, 3)}, DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	f := res.Manifest.Frames["coin"]
	if !f.Trimmed || f.SpriteSourceSize.X != 3 || f.SpriteSourceSize.Y != 3 || f.SourceSize.W != 16 || f.SourceSize.H != 12 {
		t.Fatalf("frame %+v", f)
	}
	if f.Frame.W*f.Frame.H != 60 {
		t.Fatalf("stored %d×%d, want the 10×6 trimmed area", f.Frame.W, f.Frame.H)
	}
}

func TestNoTrimKeepsWholeCanvas(t *testing.T) {
	cfg := DefaultConfig()
	cfg.Trim = false
	res, err := Build([]Source{blob("coin", 10, 6, 3)}, cfg)
	if err != nil {
		t.Fatal(err)
	}
	if f := res.Manifest.Frames["coin"]; f.Trimmed || f.Frame.W*f.Frame.H != 16*12 {
		t.Fatalf("frame %+v", f)
	}
}

func TestManualOptionsAreRecorded(t *testing.T) {
	cfg := DefaultConfig()
	cfg.Auto = false
	cfg.Layout.Heuristic, cfg.Layout.Sort = maxrects.ContactPoint, atlas.SortArea
	res, err := Build(sources(10), cfg)
	if err != nil {
		t.Fatal(err)
	}
	if res.Manifest.Meta.Heuristic != "cp" || res.Manifest.Meta.Sort != "area" {
		t.Fatalf("meta %+v", res.Manifest.Meta)
	}
}

func TestAutoNeverLosesToDefaults(t *testing.T) {
	src := sources(80)
	manual := DefaultConfig()
	manual.Auto = false
	m, err := Build(src, manual)
	if err != nil {
		t.Fatal(err)
	}
	a, err := Build(src, DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	if atlas.Better(m.Stats, a.Stats) {
		t.Fatalf("auto %+v worse than default %+v", a.Stats, m.Stats)
	}
}

func TestVerifyCatchesCorruption(t *testing.T) {
	src := sources(8)
	res, err := Build(src, DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	f := res.Manifest.Frames["sprite_03"]
	res.Pages[f.Page].SetNRGBA(f.Frame.X, f.Frame.Y, color.NRGBA{1, 2, 3, 4})
	err = Verify(src, res.Manifest, asImages(res.Pages))
	if err == nil || !strings.Contains(err.Error(), `"sprite_03" differs`) {
		t.Fatalf("Verify = %v, want a pixel mismatch for sprite_03", err)
	}
}

func TestVerifyReportsMissingAndExtraSprites(t *testing.T) {
	src := sources(5)
	res, err := Build(src, DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	changed := append([]Source{blob("new_one", 3, 3, 0)}, src[1:]...)
	err = Verify(changed, res.Manifest, asImages(res.Pages))
	if err == nil || !strings.Contains(err.Error(), `"new_one" is missing`) || !strings.Contains(err.Error(), `"sprite_00" has no source`) {
		t.Fatalf("Verify = %v", err)
	}
	if err := Verify(src, res.Manifest, nil); err == nil {
		t.Fatal("missing page images accepted")
	}
}

func TestBuildErrors(t *testing.T) {
	if _, err := Build(nil, DefaultConfig()); !errors.Is(err, ErrNoSprites) {
		t.Errorf("empty input: %v", err)
	}
	cfg := DefaultConfig()
	cfg.Layout.MaxWidth, cfg.Layout.MaxHeight = 8, 8
	var tooLarge *atlas.TooLargeError
	if _, err := Build([]Source{blob("huge", 20, 20, 0)}, cfg); !errors.As(err, &tooLarge) {
		t.Errorf("oversized sprite: %v", err)
	}
	if _, err := Build([]Source{{Name: "nil"}}, DefaultConfig()); err == nil {
		t.Error("nil image accepted")
	}
	if _, err := Build([]Source{blob("a", 2, 2, 0), blob("a", 3, 3, 0)}, DefaultConfig()); !errors.Is(err, atlas.ErrInvalidSprite) {
		t.Errorf("duplicate names: %v", err)
	}
}
