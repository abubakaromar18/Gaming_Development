package transition

import (
	"math"
	"strings"
	"testing"
)

// samples covers pixel centres on a grid plus every noise extreme, so the
// boundary cases (corners, n = 0 and n = 1) are always exercised.
func forSamples(fn func(u, v, n float64)) {
	for _, n := range []float64{0, 1.0 / 255, 0.25, 0.5, 0.999, 1} {
		for y := 0; y <= 8; y++ {
			for x := 0; x <= 8; x++ {
				fn(float64(x)/8, float64(y)/8, n)
			}
		}
	}
}

func mustMask(t *testing.T, s Spec, p float64) Mask {
	t.Helper()
	m, err := NewMask(s, p, 320, 180)
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func TestEveryKindStartsOnOldSceneAndEndsOnNewScene(t *testing.T) {
	for _, k := range Kinds() {
		spec := DefaultSpec(k)
		start, end := mustMask(t, spec, 0), mustMask(t, spec, 1)
		forSamples(func(u, v, n float64) {
			if w, g := start.At(u, v, n); w != 0 || g != 0 {
				t.Fatalf("%s at p=0 (%v,%v,n=%v): weight %v glow %v, want 0 0", k, u, v, n, w, g)
			}
			if w, g := end.At(u, v, n); w != 1 || g != 0 {
				t.Fatalf("%s at p=1 (%v,%v,n=%v): weight %v glow %v, want 1 0", k, u, v, n, w, g)
			}
		})
	}
}

func TestRevealNeverGoesBackwards(t *testing.T) {
	for _, k := range Kinds() {
		spec := DefaultSpec(k)
		spec.Angle = 2.4 // an awkward diagonal for the wipe
		spec.Center = [2]float64{0.2, 0.7}
		forSamples(func(u, v, n float64) {
			prev := 0.0
			for i := 0; i <= 100; i++ {
				w, _ := mustMask(t, spec, float64(i)/100).At(u, v, n)
				if w < prev-1e-12 {
					t.Fatalf("%s: weight fell from %v to %v at (%v,%v) step %d", k, prev, w, u, v, i)
				}
				prev = w
			}
		})
	}
}

func TestWipeTravelsAlongItsAngle(t *testing.T) {
	cases := []struct {
		angle        float64
		first, later [2]float64
	}{
		{0, [2]float64{0.05, 0.5}, [2]float64{0.95, 0.5}},             // left → right
		{math.Pi, [2]float64{0.95, 0.5}, [2]float64{0.05, 0.5}},       // right → left
		{math.Pi / 2, [2]float64{0.5, 0.05}, [2]float64{0.5, 0.95}},   // top → bottom
		{math.Pi / 4, [2]float64{0.05, 0.05}, [2]float64{0.95, 0.95}}, // diagonal
	}
	for _, c := range cases {
		spec := DefaultSpec(Wipe)
		spec.Angle = c.angle
		m := mustMask(t, spec, 0.5)
		a, _ := m.At(c.first[0], c.first[1], 0)
		b, _ := m.At(c.later[0], c.later[1], 0)
		if a != 1 || b != 0 {
			t.Errorf("angle %.2f at half way: leading side %v, trailing side %v; want 1 and 0", c.angle, a, b)
		}
	}
}

func TestIrisOpensFromItsCentreAndStaysRound(t *testing.T) {
	spec := DefaultSpec(Iris)
	spec.Center = [2]float64{0.25, 0.5}
	m := mustMask(t, spec, 0.3)
	if w, _ := m.At(0.25, 0.5, 0); w != 1 {
		t.Fatalf("centre should already be revealed, weight %v", w)
	}
	if w, _ := m.At(1, 0, 0); w != 0 {
		t.Fatalf("far corner should still be hidden, weight %v", w)
	}
	// Equal on-screen distances right and down must get equal weight:
	// 0.1 of the height is 0.1/aspect of the width.
	right, _ := m.At(0.25+0.2/m.Aspect, 0.5, 0)
	down, _ := m.At(0.25, 0.7, 0)
	if math.Abs(right-down) > 1e-9 {
		t.Fatalf("iris is not round: %v vs %v", right, down)
	}
}

func TestDissolveRevealsLowNoiseFirstWithAGlowingEdge(t *testing.T) {
	m := mustMask(t, DefaultSpec(Dissolve), 0.5)
	low, _ := m.At(0, 0, 0.1)
	high, _ := m.At(0, 0, 0.9)
	if low != 1 || high != 0 {
		t.Fatalf("low noise weight %v, high noise weight %v", low, high)
	}
	_, glow := m.At(0, 0, m.Front+m.EdgeWidth/4)
	if glow <= 0.5 {
		t.Fatalf("pixels just ahead of the front should glow, got %v", glow)
	}
	if _, g := m.At(0, 0, 0.1); g != 0 {
		t.Fatalf("revealed pixels must not glow, got %v", g)
	}
}

func TestFadeIgnoresPosition(t *testing.T) {
	m := mustMask(t, DefaultSpec(Fade), 0.37)
	forSamples(func(u, v, n float64) {
		if w, _ := m.At(u, v, n); w != 0.37 {
			t.Fatalf("fade weight %v at (%v,%v)", w, u, v)
		}
	})
}

func TestUniformsAreTypedForEbitengine(t *testing.T) {
	for _, k := range Kinds() {
		for name, v := range mustMask(t, DefaultSpec(k), 0.5).Uniforms() {
			switch v.(type) {
			case float32, []float32:
			default:
				t.Errorf("%s uniform %s has type %T", k, name, v)
			}
		}
	}
	u := mustMask(t, DefaultSpec(Iris), 0).Uniforms()
	if got := u["Aspect"].(float32); math.Abs(float64(got)-16.0/9) > 1e-6 {
		t.Errorf("aspect %v", got)
	}
}

func TestValidateReportsEveryProblem(t *testing.T) {
	s := DefaultSpec(Dissolve)
	s.Duration = 0
	s.Easing = "wobble"
	s.Softness = 2
	s.EdgeWidth = -1
	s.Center = [2]float64{1.5, 0}
	err := s.Validate()
	if err == nil {
		t.Fatal("expected errors")
	}
	for _, want := range []string{"duration", "wobble", "softness", "edge width", "center[0]"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q does not mention %q", err, want)
		}
	}
	if _, err := NewMask(DefaultSpec(Fade), 0, 0, 10); err == nil {
		t.Error("zero-size target should fail")
	}
}

func TestParseKindRoundTrips(t *testing.T) {
	for _, k := range Kinds() {
		got, err := ParseKind(k.String())
		if err != nil || got != k {
			t.Fatalf("ParseKind(%q) = %v, %v", k, got, err)
		}
	}
	if _, err := ParseKind("star-wipe"); err == nil {
		t.Fatal("expected error")
	}
}
