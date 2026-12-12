// Package fsio is the only code that touches the file system: it loads a
// folder of PNG sprites and writes or reads an atlas (page PNGs + JSON).
package fsio

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"

	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/manifest"
	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/pipeline"
)

// LoadSprites reads every .png under dir (recursively). A sprite's name is its
// path relative to dir, with forward slashes and no extension, so
// "hero/run_01.png" becomes "hero/run_01" on every OS. Results are sorted by
// name so builds don't depend on directory iteration order.
func LoadSprites(dir string) ([]pipeline.Source, error) {
	var out []pipeline.Source
	err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.EqualFold(filepath.Ext(p), ".png") {
			return nil
		}
		rel, err := filepath.Rel(dir, p)
		if err != nil {
			return err
		}
		img, err := readPNG(p)
		if err != nil {
			return err
		}
		name := strings.TrimSuffix(filepath.ToSlash(rel), path.Ext(rel))
		out = append(out, pipeline.Source{Name: name, Image: img})
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("load sprites from %s: %w", dir, err)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

// WriteAtlas writes every page PNG and then the manifest to dir. The manifest
// goes last, so a crash mid-write never leaves a manifest pointing at missing
// pages.
func WriteAtlas(dir, manifestName string, res pipeline.Result) error {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	for i, page := range res.Pages {
		if err := WritePNG(filepath.Join(dir, res.Manifest.Pages[i].Image), page); err != nil {
			return err
		}
	}
	var buf bytes.Buffer
	if err := manifest.Encode(&buf, res.Manifest); err != nil {
		return err
	}
	return writeAtomic(filepath.Join(dir, manifestName), buf.Bytes())
}

// ReadAtlas loads a manifest and the page images it lists (resolved relative
// to the manifest's directory).
func ReadAtlas(manifestPath string) (manifest.Manifest, []image.Image, error) {
	f, err := os.Open(manifestPath)
	if err != nil {
		return manifest.Manifest{}, nil, err
	}
	defer f.Close()
	m, err := manifest.Decode(f)
	if err != nil {
		return manifest.Manifest{}, nil, fmt.Errorf("%s: %w", manifestPath, err)
	}
	pages := make([]image.Image, len(m.Pages))
	for i, p := range m.Pages {
		if filepath.IsAbs(p.Image) || strings.Contains(filepath.ToSlash(p.Image), "..") {
			return manifest.Manifest{}, nil, fmt.Errorf("page image %q must be a plain relative path", p.Image)
		}
		if pages[i], err = readPNG(filepath.Join(filepath.Dir(manifestPath), p.Image)); err != nil {
			return manifest.Manifest{}, nil, err
		}
	}
	return m, pages, nil
}

// WritePNG encodes img to path atomically.
func WritePNG(path string, img image.Image) error {
	var buf bytes.Buffer
	enc := png.Encoder{CompressionLevel: png.BestCompression}
	if err := enc.Encode(&buf, img); err != nil {
		return fmt.Errorf("encode %s: %w", path, err)
	}
	return writeAtomic(path, buf.Bytes())
}

func readPNG(p string) (image.Image, error) {
	f, err := os.Open(p)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	img, err := png.Decode(f)
	if err != nil {
		return nil, fmt.Errorf("decode %s: %w", p, err)
	}
	return img, nil
}

// writeAtomic writes to a temp file in the same directory and renames it into
// place, so readers never see a half-written file.
func writeAtomic(p string, data []byte) (err error) {
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(p), ".tmp-*")
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			os.Remove(tmp.Name())
		}
	}()
	if _, err = tmp.Write(data); err != nil {
		return errors.Join(err, tmp.Close())
	}
	if err = tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), p)
}
