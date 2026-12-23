package ease

import (
	"math"
	"testing"
)

func TestCurvesHitEndpointsAndStayInRange(t *testing.T) {
	for _, name := range Names() {
		f, err := Get(name)
		if err != nil {
			t.Fatal(err)
		}
		if got := f(0); got != 0 {
			t.Errorf("%s(0) = %v, want 0", name, got)
		}
		if got := f(1); math.Abs(got-1) > 1e-12 {
			t.Errorf("%s(1) = %v, want 1", name, got)
		}
		prev := 0.0
		for i := 1; i <= 1000; i++ {
			v := f(float64(i) / 1000)
			if v < prev-1e-12 || v < 0 || v > 1+1e-12 {
				t.Fatalf("%s not monotonic in [0,1] at step %d: %v after %v", name, i, v, prev)
			}
			prev = v
		}
	}
}

func TestGetClampsInput(t *testing.T) {
	f, _ := Get("in-quad")
	if f(-3) != 0 || f(7) != 1 || f(math.NaN()) != 0 {
		t.Fatal("inputs outside [0,1] must clamp")
	}
}

func TestUnknownCurve(t *testing.T) {
	if _, err := Get("bouncy"); err == nil {
		t.Fatal("expected error for unknown curve")
	}
}
