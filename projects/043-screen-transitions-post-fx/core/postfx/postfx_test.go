package postfx

import (
	"math"
	"testing"
)

func TestOffsetIsZeroAtCentreAndPointsOutward(t *testing.T) {
	if dx, dy := Offset(160, 90, 320, 180, 8); dx != 0 || dy != 0 {
		t.Fatalf("centre offset %v,%v", dx, dy)
	}
	dx, dy := Offset(320, 180, 320, 180, 8)
	if math.Abs(math.Hypot(dx, dy)-8) > 1e-9 || dx <= 0 || dy <= 0 {
		t.Fatalf("corner offset %v,%v should be 8 px outward", dx, dy)
	}
	lx, ly := Offset(0, 0, 320, 180, 8)
	if lx != -dx || ly != -dy {
		t.Fatal("opposite corners must mirror")
	}
}

func TestBell(t *testing.T) {
	if Bell(0) != 0 || Bell(1) > 1e-12 || Bell(0.5) != 1 || Bell(-1) != 0 {
		t.Fatal("bell shape wrong")
	}
}

func TestPulseHalvesEachHalfLifeAtAnyFrameRate(t *testing.T) {
	a, _ := NewPulse(0.2, 100)
	b, _ := NewPulse(0.2, 100)
	a.Kick(8)
	b.Kick(8)
	_ = a.Update(0.2)
	for i := 0; i < 25; i++ {
		_ = b.Update(0.2 / 25)
	}
	if math.Abs(a.Value()-4) > 1e-9 || math.Abs(a.Value()-b.Value()) > 1e-9 {
		t.Fatalf("one step %v, 25 steps %v, want 4", a.Value(), b.Value())
	}
}

func TestPulseSaturatesAndSettles(t *testing.T) {
	p, _ := NewPulse(0.1, 10)
	for i := 0; i < 5; i++ {
		p.Kick(4)
	}
	p.Kick(-50)
	if p.Value() != 10 {
		t.Fatalf("value %v, want capped at 10", p.Value())
	}
	_ = p.Update(5)
	if p.Value() != 0 {
		t.Fatalf("value %v should settle to exactly 0", p.Value())
	}
}

func TestPulseRejectsBadInput(t *testing.T) {
	if _, err := NewPulse(0, 1); err == nil {
		t.Error("zero half-life")
	}
	if _, err := NewPulse(1, math.Inf(1)); err == nil {
		t.Error("infinite max")
	}
	p, _ := NewPulse(1, 1)
	if err := p.Update(-1); err == nil {
		t.Error("negative dt")
	}
}
