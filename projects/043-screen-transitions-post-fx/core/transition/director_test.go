package transition

import (
	"errors"
	"math"
	"reflect"
	"testing"
)

func linearSpec(k Kind, seconds float64) Spec {
	s := DefaultSpec(k)
	s.Duration = seconds
	s.Easing = "linear"
	return s
}

func newDirector(t *testing.T) *Director {
	t.Helper()
	d, err := NewDirector(3, 0)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

func update(t *testing.T, d *Director, dt float64) []Event {
	t.Helper()
	ev, err := d.Update(dt)
	if err != nil {
		t.Fatal(err)
	}
	return ev
}

func TestTransitionRunsAndSwapsScene(t *testing.T) {
	d := newDirector(t)
	if err := d.Request(1, linearSpec(Wipe, 1)); err != nil {
		t.Fatal(err)
	}
	if ev := update(t, d, 0.25); !reflect.DeepEqual(ev, []Event{{Started, 0, 1}}) {
		t.Fatalf("events %v", ev)
	}
	f := d.Frame()
	if !f.Active || f.From != 0 || f.To != 1 || math.Abs(f.Raw-0.25) > 1e-12 {
		t.Fatalf("frame %+v", f)
	}
	if update(t, d, 0.5) != nil {
		t.Fatal("no events mid-transition")
	}
	if ev := update(t, d, 0.25); !reflect.DeepEqual(ev, []Event{{Finished, 0, 1}}) {
		t.Fatalf("events %v", ev)
	}
	if f := d.Frame(); f.Active || f.From != 1 || d.Current() != 1 {
		t.Fatalf("after finish: %+v", f)
	}
}

func TestEasingShapesProgress(t *testing.T) {
	d := newDirector(t)
	s := linearSpec(Fade, 1)
	s.Easing = "in-quad"
	_ = d.Request(2, s)
	update(t, d, 0.5)
	if f := d.Frame(); f.Raw != 0.5 || f.Eased != 0.25 {
		t.Fatalf("raw %v eased %v", f.Raw, f.Eased)
	}
}

func TestRequestsDuringATransitionQueueLatestWins(t *testing.T) {
	d := newDirector(t)
	_ = d.Request(1, linearSpec(Fade, 1))
	update(t, d, 0.1)
	_ = d.Request(0, linearSpec(Iris, 1))
	_ = d.Request(2, linearSpec(Dissolve, 1)) // replaces the request for 0
	if d.Target() != 2 {
		t.Fatalf("target %d", d.Target())
	}
	ev := update(t, d, 1.2) // finishes the fade with 0.3 s left over
	want := []Event{{Finished, 0, 1}, {Started, 1, 2}}
	if !reflect.DeepEqual(ev, want) {
		t.Fatalf("events %v, want %v", ev, want)
	}
	if f := d.Frame(); f.Spec.Kind != Dissolve || math.Abs(f.Raw-0.3) > 1e-9 {
		t.Fatalf("leftover time not carried: %+v", f)
	}
}

func TestQueuedRequestBackToArrivalSceneIsDropped(t *testing.T) {
	d := newDirector(t)
	_ = d.Request(1, linearSpec(Fade, 1))
	update(t, d, 0.5)
	_ = d.Request(1, linearSpec(Fade, 1))
	ev := update(t, d, 1)
	if !reflect.DeepEqual(ev, []Event{{Finished, 0, 1}}) || d.Frame().Active {
		t.Fatalf("events %v frame %+v", ev, d.Frame())
	}
}

func TestOneBigStepCanFinishSeveralQueuedTransitions(t *testing.T) {
	d := newDirector(t)
	_ = d.Request(1, linearSpec(Wipe, 0.1))
	ev := update(t, d, 5) // e.g. the game was paused in a debugger
	if len(ev) != 2 || d.Current() != 1 {
		t.Fatalf("events %v current %d", ev, d.Current())
	}
}

func TestResultDoesNotDependOnFrameRate(t *testing.T) {
	run := func(dt float64) Frame {
		d := newDirector(t)
		_ = d.Request(1, linearSpec(Fade, 0.5))
		elapsed := 0.0
		for elapsed+dt <= 0.6+1e-9 {
			if elapsed > 0.2 && d.Target() == 1 {
				_ = d.Request(2, linearSpec(Iris, 0.5))
			}
			update(t, d, dt)
			elapsed += dt
		}
		return d.Frame()
	}
	a, b := run(0.1), run(0.05)
	if a.From != b.From || a.To != b.To || math.Abs(a.Raw-b.Raw) > 1e-9 {
		t.Fatalf("10 Hz %+v vs 20 Hz %+v", a, b)
	}
}

func TestDirectorRejectsBadInput(t *testing.T) {
	if _, err := NewDirector(0, 0); err == nil {
		t.Error("zero scenes")
	}
	if _, err := NewDirector(2, 2); err == nil {
		t.Error("start out of range")
	}
	d := newDirector(t)
	if err := d.Request(0, DefaultSpec(Fade)); !errors.Is(err, ErrSameScene) {
		t.Errorf("same scene: %v", err)
	}
	if err := d.Request(3, DefaultSpec(Fade)); err == nil {
		t.Error("scene out of range")
	}
	if err := d.Request(1, Spec{Kind: Fade}); err == nil {
		t.Error("invalid spec")
	}
	for _, dt := range []float64{-0.1, math.NaN(), math.Inf(1)} {
		if _, err := d.Update(dt); err == nil {
			t.Errorf("dt %v accepted", dt)
		}
	}
}
