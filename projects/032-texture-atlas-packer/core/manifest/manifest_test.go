package manifest

import (
	"bytes"
	"errors"
	"strings"
	"testing"
)

func sample() Manifest {
	return Manifest{
		Meta:  Meta{App: "atlaspack", Version: Version, Format: "RGBA8888", Heuristic: "bssf", Sort: "maxside", Padding: 2},
		Pages: []Page{{Image: "atlas-0.png", Size: Size{64, 32}}},
		Frames: map[string]Frame{
			"coin": {Page: 0, Frame: Rect{0, 0, 10, 12}, Trimmed: true, SpriteSourceSize: Rect{3, 2, 10, 12}, SourceSize: Size{16, 16}},
			"pole": {Page: 0, Frame: Rect{12, 0, 30, 6}, Rotated: true, SpriteSourceSize: Rect{0, 0, 6, 30}, SourceSize: Size{6, 30}},
		},
	}
}

func TestRoundTrip(t *testing.T) {
	var buf bytes.Buffer
	if err := Encode(&buf, sample()); err != nil {
		t.Fatal(err)
	}
	got, err := Decode(&buf)
	if err != nil {
		t.Fatal(err)
	}
	if got.Frames["pole"] != sample().Frames["pole"] || got.Pages[0] != sample().Pages[0] || got.Meta != sample().Meta {
		t.Fatalf("round trip changed the manifest: %+v", got)
	}
}

func TestEncodingIsDeterministic(t *testing.T) {
	var a, b bytes.Buffer
	if err := Encode(&a, sample()); err != nil {
		t.Fatal(err)
	}
	if err := Encode(&b, sample()); err != nil {
		t.Fatal(err)
	}
	if a.String() != b.String() {
		t.Fatal("two encodings differ")
	}
	if strings.Index(a.String(), `"coin"`) > strings.Index(a.String(), `"pole"`) {
		t.Fatal("frame keys are not sorted")
	}
}

func TestValidateCatchesInconsistencies(t *testing.T) {
	cases := map[string]func(*Manifest){
		"version":     func(m *Manifest) { m.Meta.Version = 99 },
		"no pages":    func(m *Manifest) { m.Pages = nil },
		"bad page":    func(m *Manifest) { m.Pages[0].Image = "" },
		"page ref":    func(m *Manifest) { f := m.Frames["coin"]; f.Page = 3; m.Frames["coin"] = f },
		"off page":    func(m *Manifest) { f := m.Frames["coin"]; f.Frame.X = 60; m.Frames["coin"] = f },
		"rotation":    func(m *Manifest) { f := m.Frames["pole"]; f.Rotated = false; m.Frames["pole"] = f },
		"trim bounds": func(m *Manifest) { f := m.Frames["coin"]; f.SpriteSourceSize.X = 10; m.Frames["coin"] = f },
	}
	for name, mutate := range cases {
		m := sample()
		m.Pages = append([]Page(nil), m.Pages...)
		mutate(&m)
		if err := m.Validate(); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: Validate() = %v, want ErrInvalid", name, err)
		}
	}
}

func TestDecodeRejectsUnknownFields(t *testing.T) {
	var buf bytes.Buffer
	if err := Encode(&buf, sample()); err != nil {
		t.Fatal(err)
	}
	bad := strings.Replace(buf.String(), `"app"`, `"aap"`, 1)
	if _, err := Decode(strings.NewReader(bad)); err == nil {
		t.Fatal("unknown field accepted")
	}
}
