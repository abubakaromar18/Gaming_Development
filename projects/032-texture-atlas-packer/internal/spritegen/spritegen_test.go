package spritegen

import (
	"math/rand/v2"
	"testing"
)

func TestGenerateIsReproducible(t *testing.T) {
	cfg := Config{Count: 20, MinSize: 6, MaxSize: 40, MaxMargin: 5}
	a, err := Generate(rand.New(rand.NewPCG(1, 2)), cfg)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := Generate(rand.New(rand.NewPCG(1, 2)), cfg)
	for i := range a {
		if a[i].Name != b[i].Name || string(a[i].Image.Pix) != string(b[i].Image.Pix) {
			t.Fatalf("sprite %d differs between runs with the same seed", i)
		}
	}
	c, _ := Generate(rand.New(rand.NewPCG(3, 4)), cfg)
	same := true
	for i := range a {
		same = same && string(a[i].Image.Pix) == string(c[i].Image.Pix)
	}
	if same {
		t.Fatal("different seeds produced identical sprites")
	}
}

func TestSpritesHaveVisibleAndTransparentPixels(t *testing.T) {
	sprites, err := Generate(rand.New(rand.NewPCG(9, 9)), Config{Count: 30, MinSize: 8, MaxSize: 24, MaxMargin: 3})
	if err != nil {
		t.Fatal(err)
	}
	names := map[string]bool{}
	for _, s := range sprites {
		if names[s.Name] {
			t.Fatalf("duplicate name %s", s.Name)
		}
		names[s.Name] = true
		opaque, partial := 0, 0
		for i := 3; i < len(s.Image.Pix); i += 4 {
			switch a := s.Image.Pix[i]; {
			case a == 255:
				opaque++
			case a > 0:
				partial++
			}
		}
		if opaque == 0 || partial == 0 {
			t.Fatalf("%s: %d opaque, %d anti-aliased pixels; want both", s.Name, opaque, partial)
		}
	}
}

func TestConfigValidation(t *testing.T) {
	bad := []Config{
		{Count: 0, MinSize: 4, MaxSize: 8},
		{Count: 1, MinSize: 1, MaxSize: 8},
		{Count: 1, MinSize: 9, MaxSize: 8},
		{Count: 1, MinSize: 4, MaxSize: 8, MaxMargin: -1},
	}
	for _, c := range bad {
		if _, err := Generate(rand.New(rand.NewPCG(0, 0)), c); err == nil {
			t.Errorf("config %+v accepted", c)
		}
	}
}
