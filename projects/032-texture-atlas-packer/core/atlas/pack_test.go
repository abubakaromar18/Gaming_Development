package atlas

import (
	"errors"
	"fmt"
	"math/rand/v2"
	"strings"
	"testing"

	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/maxrects"
)

func randomSprites(seed uint64, n, minSize, maxSize int) []Sprite {
	rng := rand.New(rand.NewPCG(seed, 0xa71a5))
	out := make([]Sprite, n)
	for i := range out {
		out[i] = Sprite{
			Name: fmt.Sprintf("s%03d", i),
			W:    minSize + rng.IntN(maxSize-minSize+1),
			H:    minSize + rng.IntN(maxSize-minSize+1),
		}
	}
	return out
}

// footprint is the page area a frame reserves, including extrusion and the
// padding gap on every side that the layout must keep clear.
func footprint(f Frame, opt Options) maxrects.Rect {
	e := opt.Extrude
	return maxrects.Rect{X: f.X - e, Y: f.Y - e, W: f.W + 2*e, H: f.H + 2*e}
}

// checkLayout verifies the physical guarantees of a layout: every sprite is on
// a real page, inside the border, the right size, and at least Padding away
// from every other sprite's extruded footprint.
func checkLayout(t *testing.T, sprites []Sprite, l Layout, opt Options) {
	t.Helper()
	if len(l.Frames) != len(sprites) {
		t.Fatalf("%d frames for %d sprites", len(l.Frames), len(sprites))
	}
	for i, f := range l.Frames {
		s := sprites[i]
		if f.Name != s.Name {
			t.Fatalf("frame %d is %q, want %q (frames must keep input order)", i, f.Name, s.Name)
		}
		w, h := s.W, s.H
		if f.Rotated {
			w, h = h, w
		}
		if f.W != w || f.H != h {
			t.Fatalf("%s: frame %d×%d, sprite %d×%d rotated=%v", s.Name, f.W, f.H, s.W, s.H, f.Rotated)
		}
		if f.Rotated && !opt.AllowRotate {
			t.Fatalf("%s rotated with rotation disabled", s.Name)
		}
		if f.Page < 0 || f.Page >= len(l.Pages) {
			t.Fatalf("%s on page %d of %d", s.Name, f.Page, len(l.Pages))
		}
		pg := l.Pages[f.Page]
		inner := maxrects.Rect{X: opt.Border, Y: opt.Border, W: pg.Width - 2*opt.Border, H: pg.Height - 2*opt.Border}
		if fp := footprint(f, opt); !inner.Contains(fp) {
			t.Fatalf("%s footprint %v outside page interior %v", s.Name, fp, inner)
		}
	}
	for i, a := range l.Frames {
		fa := footprint(a, opt)
		grown := maxrects.Rect{X: fa.X, Y: fa.Y, W: fa.W + opt.Padding, H: fa.H + opt.Padding}
		for _, b := range l.Frames[i+1:] {
			if a.Page != b.Page {
				continue
			}
			fb := footprint(b, opt)
			gb := maxrects.Rect{X: fb.X, Y: fb.Y, W: fb.W + opt.Padding, H: fb.H + opt.Padding}
			if grown.Intersects(fb) || gb.Intersects(fa) {
				t.Fatalf("%s %v and %s %v closer than padding %d", a.Name, fa, b.Name, fb, opt.Padding)
			}
		}
	}
	for i, p := range l.Pages {
		if p.Width > opt.MaxWidth || p.Height > opt.MaxHeight || p.Width <= 0 || p.Height <= 0 {
			t.Fatalf("page %d is %d×%d, max %d×%d", i, p.Width, p.Height, opt.MaxWidth, opt.MaxHeight)
		}
		if opt.PowerOfTwo && (!isPow2(p.Width) || !isPow2(p.Height)) {
			t.Fatalf("page %d is %d×%d, want powers of two", i, p.Width, p.Height)
		}
	}
}

func TestPackSingleSpriteCropsPageToContent(t *testing.T) {
	opt := DefaultOptions()
	opt.Padding, opt.Border, opt.Extrude = 2, 3, 1
	l, err := Pack([]Sprite{{"hero", 20, 10}}, opt)
	if err != nil {
		t.Fatal(err)
	}
	f := l.Frames[0]
	if f.X != 4 || f.Y != 4 || f.W != 20 || f.H != 10 || f.Rotated {
		t.Fatalf("frame = %+v, want content at (4,4) 20×10", f)
	}
	// border + extrude + 20 + extrude + border; trailing padding is not kept.
	if l.Pages[0] != (Page{Width: 3 + 1 + 20 + 1 + 3, Height: 3 + 1 + 10 + 1 + 3}) {
		t.Fatalf("page = %+v", l.Pages[0])
	}
}

func TestPaddingIsExactBetweenNeighbours(t *testing.T) {
	opt := DefaultOptions()
	opt.Padding, opt.AllowRotate, opt.Heuristic, opt.Sort = 5, false, maxrects.BottomLeft, SortNone
	opt.MaxWidth, opt.MaxHeight = 25, 10
	l, err := Pack([]Sprite{{"a", 10, 10}, {"b", 10, 10}}, opt)
	if err != nil {
		t.Fatal(err)
	}
	if l.Frames[0].X != 0 || l.Frames[1].X != 15 || len(l.Pages) != 1 {
		t.Fatalf("frames %+v pages %+v, want x=0 and x=15 on one page", l.Frames, l.Pages)
	}
	if l.Pages[0].Width != 25 {
		t.Fatalf("page width %d, want 25 (no trailing padding)", l.Pages[0].Width)
	}
}

func TestOverflowOpensNewPages(t *testing.T) {
	opt := DefaultOptions()
	opt.MaxWidth, opt.MaxHeight, opt.Padding = 64, 64, 0
	sprites := make([]Sprite, 9)
	for i := range sprites {
		sprites[i] = Sprite{fmt.Sprintf("tile%d", i), 32, 32}
	}
	l, err := Pack(sprites, opt)
	if err != nil {
		t.Fatal(err)
	}
	if len(l.Pages) != 3 {
		t.Fatalf("%d pages, want 3 (4 + 4 + 1 tiles)", len(l.Pages))
	}
	if l.Pages[2] != (Page{32, 32}) {
		t.Fatalf("last page %+v, want cropped to 32×32", l.Pages[2])
	}
	checkLayout(t, sprites, l, opt)
}

func TestLaterSpritesBackfillEarlierPages(t *testing.T) {
	// SortNone: a big sprite fills most of page 0, a second big one opens page
	// 1, then a small one should go back to the hole on page 0.
	opt := DefaultOptions()
	opt.MaxWidth, opt.MaxHeight, opt.Padding, opt.Sort, opt.AllowRotate = 100, 100, 0, SortNone, false
	l, err := Pack([]Sprite{{"big1", 100, 80}, {"big2", 100, 80}, {"small", 50, 20}}, opt)
	if err != nil {
		t.Fatal(err)
	}
	if l.Frames[2].Page != 0 {
		t.Fatalf("small sprite went to page %d, want 0", l.Frames[2].Page)
	}
}

func TestPowerOfTwoPages(t *testing.T) {
	opt := DefaultOptions()
	opt.PowerOfTwo = true
	sprites := randomSprites(3, 40, 5, 70)
	l, err := Pack(sprites, opt)
	if err != nil {
		t.Fatal(err)
	}
	checkLayout(t, sprites, l, opt)
}

func TestRotationOnlyWhenAllowed(t *testing.T) {
	opt := DefaultOptions()
	opt.MaxWidth, opt.MaxHeight, opt.Padding = 100, 20, 0
	tall := []Sprite{{"pole", 10, 90}}
	if _, err := Pack(tall, opt); err != nil {
		t.Fatalf("rotation allowed: %v", err)
	}
	opt.AllowRotate = false
	var tooLarge *TooLargeError
	if _, err := Pack(tall, opt); !errors.As(err, &tooLarge) || tooLarge.Name != "pole" {
		t.Fatalf("rotation disabled: got %v, want TooLargeError for pole", err)
	}
}

func TestTooLargeCountsPaddingAndExtrusion(t *testing.T) {
	opt := DefaultOptions()
	opt.MaxWidth, opt.MaxHeight, opt.Padding, opt.Extrude = 32, 32, 2, 1
	if _, err := Pack([]Sprite{{"fits", 30, 30}}, opt); err != nil {
		t.Fatalf("30 + 2×1 extrude = 32 should fit: %v", err)
	}
	var tooLarge *TooLargeError
	if _, err := Pack([]Sprite{{"big", 31, 30}}, opt); !errors.As(err, &tooLarge) {
		t.Fatalf("got %v, want TooLargeError", err)
	}
}

func TestInvalidInputsAreAllReported(t *testing.T) {
	_, err := Pack([]Sprite{{"", 1, 1}, {"a", 0, 4}, {"b", 2, 2}, {"b", 3, 3}}, DefaultOptions())
	if !errors.Is(err, ErrInvalidSprite) {
		t.Fatalf("got %v, want ErrInvalidSprite", err)
	}
	for _, want := range []string{"no name", `"a" has size 0×4`, `duplicate name "b"`} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q missing %q", err, want)
		}
	}

	bad := Options{MaxWidth: 100, MaxHeight: 60, Padding: -1, Border: 40, PowerOfTwo: true, Heuristic: 9, Sort: 9}
	err = bad.Validate()
	for _, want := range []string{">= 0", "leaves no room", "power-of-two", "heuristic", "sort"} {
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("Validate() = %v, missing %q", err, want)
		}
	}
}

func TestRandomLayoutsAreValid(t *testing.T) {
	for seed := uint64(1); seed <= 12; seed++ {
		opt := DefaultOptions()
		opt.MaxWidth, opt.MaxHeight = 256, 256
		opt.Padding, opt.Border, opt.Extrude = int(seed%4), int(seed%3), int(seed%2)
		opt.PowerOfTwo = seed%2 == 0
		opt.AllowRotate = seed%3 != 0
		opt.Tight = seed%4 != 1
		opt.Heuristic = maxrects.Heuristics()[seed%5]
		opt.Sort = SortOrders()[seed%6]
		sprites := randomSprites(seed, 120, 3, 90)
		l, err := Pack(sprites, opt)
		if err != nil {
			t.Fatalf("seed %d: %v", seed, err)
		}
		checkLayout(t, sprites, l, opt)
	}
}

func TestLayoutIndependentOfInputOrderWhenSorted(t *testing.T) {
	sprites := randomSprites(5, 60, 4, 50)
	reversed := make([]Sprite, len(sprites))
	for i, s := range sprites {
		reversed[len(sprites)-1-i] = s
	}
	opt := DefaultOptions()
	a, _ := Pack(sprites, opt)
	b, _ := Pack(reversed, opt)
	byName := map[string]Frame{}
	for _, f := range a.Frames {
		byName[f.Name] = f
	}
	for _, f := range b.Frames {
		if byName[f.Name] != f {
			t.Fatalf("%s: %+v vs %+v", f.Name, byName[f.Name], f)
		}
	}
}

func TestTightSearchShrinksTheLastPage(t *testing.T) {
	sprites := randomSprites(21, 100, 4, 40)
	for _, pot := range []bool{false, true} {
		opt := DefaultOptions()
		opt.PowerOfTwo, opt.Heuristic = pot, maxrects.BestShortSideFit
		opt.Tight = false
		loose, err := Pack(sprites, opt)
		if err != nil {
			t.Fatal(err)
		}
		opt.Tight = true
		tight, err := Pack(sprites, opt)
		if err != nil {
			t.Fatal(err)
		}
		checkLayout(t, sprites, tight, opt)
		ls, ts := loose.Stats(), tight.Stats()
		if ts.Pages != ls.Pages || ts.PageArea >= ls.PageArea {
			t.Errorf("pot=%v: tight %+v is not smaller than loose %+v", pot, ts, ls)
		}
		// The greedy packer spreads ~60k px of sprites over a 1024-wide bin;
		// the search should land well below a quarter of the full page.
		if ts.PageArea > 1024*1024/4 {
			t.Errorf("pot=%v: tight page area %d is still large", pot, ts.PageArea)
		}
	}
}

func TestTightOnlyTouchesTheLastPage(t *testing.T) {
	sprites := randomSprites(8, 200, 10, 60)
	opt := DefaultOptions()
	opt.MaxWidth, opt.MaxHeight = 256, 256
	opt.Tight = false
	loose, _ := Pack(sprites, opt)
	opt.Tight = true
	tight, _ := Pack(sprites, opt)
	if len(tight.Pages) < 3 {
		t.Fatalf("want several pages, got %d", len(tight.Pages))
	}
	last := len(tight.Pages) - 1
	for i := range tight.Frames {
		if loose.Frames[i].Page != last && tight.Frames[i] != loose.Frames[i] {
			t.Fatalf("frame on page %d moved: %+v -> %+v", loose.Frames[i].Page, loose.Frames[i], tight.Frames[i])
		}
	}
	checkLayout(t, sprites, tight, opt)
}

func TestCandidateSizes(t *testing.T) {
	if got := candidateSizes(1024, Options{PowerOfTwo: true, Border: 2}); fmt.Sprint(got) != "[8 16 32 64 128 256 512 1024]" {
		t.Errorf("pot sizes %v", got)
	}
	got := candidateSizes(100, Options{})
	if len(got) != 16 || got[0] != 7 || got[15] != 100 {
		t.Errorf("linear sizes %v", got)
	}
}

func TestSortOrders(t *testing.T) {
	sprites := []Sprite{{"wide", 40, 5}, {"tall", 5, 30}, {"big", 20, 20}, {"b2", 20, 20}}
	names := func(o SortOrder) string {
		s := ""
		for _, i := range sortedIndices(sprites, o) {
			s += sprites[i].Name + " "
		}
		return s
	}
	cases := map[SortOrder]string{
		SortNone:      "wide tall big b2 ",
		SortArea:      "b2 big wide tall ", // 400, 400 (name tie-break), 200, 150
		SortMaxSide:   "wide tall b2 big ",
		SortPerimeter: "wide b2 big tall ",
		SortHeight:    "tall b2 big wide ",
		SortWidth:     "wide b2 big tall ",
	}
	for o, want := range cases {
		if got := names(o); got != want {
			t.Errorf("%v: %q, want %q", o, got, want)
		}
		if p, err := ParseSortOrder(o.String()); err != nil || p != o {
			t.Errorf("ParseSortOrder(%q) = %v, %v", o, p, err)
		}
	}
	if _, err := ParseSortOrder("random"); err == nil {
		t.Error("unknown sort accepted")
	}
}

func TestPackBestIsNoWorseThanAnyTrial(t *testing.T) {
	sprites := randomSprites(11, 150, 4, 80)
	opt := DefaultOptions()
	opt.MaxWidth, opt.MaxHeight = 512, 512
	trials, err := Compare(sprites, opt)
	if err != nil {
		t.Fatal(err)
	}
	if len(trials) != len(maxrects.Heuristics())*len(SortOrders()) {
		t.Fatalf("%d trials", len(trials))
	}
	best, err := PackBest(sprites, opt)
	if err != nil {
		t.Fatal(err)
	}
	for _, tr := range trials {
		if Better(tr.Stats, best.Stats) {
			t.Fatalf("trial %v/%v %+v beats chosen %+v", tr.Options.Heuristic, tr.Options.Sort, tr.Stats, best.Stats)
		}
	}
	checkLayout(t, sprites, best.Layout, best.Options)
	// Sorting matters: feeding sprites in arbitrary order should not be the
	// best strategy on a random set.
	if best.Options.Sort == SortNone {
		t.Errorf("unsorted input won; expected a sorted order to pack tighter")
	}
}

func TestStats(t *testing.T) {
	l := Layout{
		Pages:  []Page{{10, 10}, {4, 4}},
		Frames: []Frame{{W: 5, H: 10}, {W: 4, H: 4}},
	}
	s := l.Stats()
	if s.Pages != 2 || s.PageArea != 116 || s.SpriteArea != 66 {
		t.Fatalf("stats %+v", s)
	}
	if (Layout{}).Stats().Occupancy != 0 {
		t.Fatal("empty layout occupancy should be 0")
	}
}
