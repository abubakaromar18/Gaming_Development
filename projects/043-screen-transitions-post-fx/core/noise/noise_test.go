package noise

import (
	"bytes"
	"math/rand"
	"testing"
)

func gen(t *testing.T, seed int64) []byte {
	t.Helper()
	img, err := Generate(rand.New(rand.NewSource(seed)), 96, 54, 16, 4)
	if err != nil {
		t.Fatal(err)
	}
	return img.Pix
}

func TestSameSeedSameNoise(t *testing.T) {
	if !bytes.Equal(gen(t, 7), gen(t, 7)) {
		t.Fatal("noise is not reproducible")
	}
	if bytes.Equal(gen(t, 7), gen(t, 8)) {
		t.Fatal("different seeds gave identical noise")
	}
}

func TestNoiseSpansFullRangeAndIsSpread(t *testing.T) {
	pix := gen(t, 3)
	var lo, hi uint8 = 255, 0
	var buckets [4]int
	for _, p := range pix {
		lo, hi = min(lo, p), max(hi, p)
		buckets[p/64]++
	}
	if lo != 0 || hi != 255 {
		t.Fatalf("range %d..%d, want 0..255", lo, hi)
	}
	for i, n := range buckets {
		if n < len(pix)/50 {
			t.Fatalf("quartile %d nearly empty (%d of %d): dissolve would stall", i, n, len(pix))
		}
	}
}

func TestNoiseIsSmooth(t *testing.T) {
	// Neighbouring pixels should usually be close: value noise, not static.
	img, _ := Generate(rand.New(rand.NewSource(1)), 64, 64, 16, 1)
	total := 0
	for y := 0; y < 64; y++ {
		for x := 1; x < 64; x++ {
			d := int(img.GrayAt(x, y).Y) - int(img.GrayAt(x-1, y).Y)
			total += max(d, -d)
		}
	}
	if avg := float64(total) / (64 * 63); avg > 12 {
		t.Fatalf("average neighbour step %.1f is too rough", avg)
	}
}

func TestGenerateRejectsBadArgs(t *testing.T) {
	rng := rand.New(rand.NewSource(1))
	bad := []func() error{
		func() error { _, err := Generate(nil, 4, 4, 2, 1); return err },
		func() error { _, err := Generate(rng, 0, 4, 2, 1); return err },
		func() error { _, err := Generate(rng, 4, 4, 0.5, 1); return err },
		func() error { _, err := Generate(rng, 4, 4, 2, 0); return err },
	}
	for i, f := range bad {
		if f() == nil {
			t.Errorf("case %d accepted", i)
		}
	}
}
