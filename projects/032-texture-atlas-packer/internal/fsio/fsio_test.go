package fsio

import (
	"image"
	"image/color"
	"os"
	"path/filepath"
	"testing"

	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/pipeline"
)

func square(c color.NRGBA, size int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	for i := 0; i < len(img.Pix); i += 4 {
		img.Pix[i], img.Pix[i+1], img.Pix[i+2], img.Pix[i+3] = c.R, c.G, c.B, c.A
	}
	return img
}

func TestLoadSpritesNamesBySlashPath(t *testing.T) {
	dir := t.TempDir()
	must(t, WritePNG(filepath.Join(dir, "b.png"), square(color.NRGBA{255, 0, 0, 255}, 4)))
	must(t, WritePNG(filepath.Join(dir, "hero", "run_01.PNG"), square(color.NRGBA{0, 255, 0, 255}, 6)))
	must(t, os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("ignored"), 0o644))

	got, err := LoadSprites(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Name != "b" || got[1].Name != "hero/run_01" {
		t.Fatalf("names = %v", names(got))
	}
}

func TestLoadSpritesReportsBadPNG(t *testing.T) {
	dir := t.TempDir()
	must(t, os.WriteFile(filepath.Join(dir, "broken.png"), []byte("not a png"), 0o644))
	if _, err := LoadSprites(dir); err == nil {
		t.Fatal("corrupt PNG accepted")
	}
	if _, err := LoadSprites(filepath.Join(dir, "missing")); err == nil {
		t.Fatal("missing directory accepted")
	}
}

func TestWriteThenReadAtlasVerifies(t *testing.T) {
	src := []pipeline.Source{
		{Name: "red", Image: square(color.NRGBA{255, 0, 0, 255}, 8)},
		{Name: "blue", Image: square(color.NRGBA{0, 0, 255, 128}, 5)},
	}
	res, err := pipeline.Build(src, pipeline.DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	must(t, WriteAtlas(dir, "atlas.json", res))

	m, pages, err := ReadAtlas(filepath.Join(dir, "atlas.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := pipeline.Verify(src, m, pages); err != nil {
		t.Fatal(err)
	}
	leftovers, _ := filepath.Glob(filepath.Join(dir, ".tmp-*"))
	if len(leftovers) != 0 {
		t.Fatalf("temp files left behind: %v", leftovers)
	}
}

func TestReadAtlasRejectsEscapingPagePaths(t *testing.T) {
	dir := t.TempDir()
	res, err := pipeline.Build([]pipeline.Source{{Name: "a", Image: square(color.NRGBA{1, 1, 1, 255}, 2)}}, pipeline.DefaultConfig())
	if err != nil {
		t.Fatal(err)
	}
	res.Manifest.Pages[0].Image = "../outside.png"
	must(t, WriteAtlas(dir, "atlas.json", res))
	if _, _, err := ReadAtlas(filepath.Join(dir, "atlas.json")); err == nil {
		t.Fatal("page path with .. accepted")
	}
}

func names(s []pipeline.Source) []string {
	out := make([]string, len(s))
	for i, x := range s {
		out[i] = x.Name
	}
	return out
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
