package scene

import (
	"reflect"
	"testing"
)

func TestScenesAreDeterministicAndAnimated(t *testing.T) {
	for _, s := range All() {
		a := s.Build(nil, 1.25, 640, 360)
		b := s.Build(nil, 1.25, 640, 360)
		if len(a) < 5 {
			t.Errorf("%s has only %d shapes", s.Name, len(a))
		}
		if !reflect.DeepEqual(a, b) {
			t.Errorf("%s is not a pure function of time", s.Name)
		}
		if reflect.DeepEqual(a, s.Build(nil, 3.5, 640, 360)) {
			t.Errorf("%s does not animate", s.Name)
		}
	}
}

func TestBuildReusesTheSlice(t *testing.T) {
	s := All()[1]
	buf := s.Build(nil, 0, 320, 180)
	again := s.Build(buf[:0], 0, 320, 180)
	if &buf[0] != &again[0] {
		t.Fatal("Build should append into the provided slice")
	}
}

func TestShapesAreOpaque(t *testing.T) {
	for _, s := range All() {
		if s.Background.A != 0xff {
			t.Errorf("%s background is translucent", s.Name)
		}
		for _, sh := range s.Build(nil, 2, 320, 180) {
			if sh.Color.A != 0xff {
				t.Fatalf("%s has a translucent shape; the compositor assumes opaque scenes", s.Name)
			}
		}
	}
}
