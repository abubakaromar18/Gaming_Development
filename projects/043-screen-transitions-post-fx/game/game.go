package main

import (
	"errors"
	"fmt"
	"math/rand"

	"github.com/hajimehoshi/ebiten/v2"
	"github.com/hajimehoshi/ebiten/v2/ebitenutil"
	"github.com/hajimehoshi/ebiten/v2/inpututil"
	"github.com/hajimehoshi/ebiten/v2/vector"

	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/ease"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/noise"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/postfx"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/scene"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/transition"
	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/shaders"
)

const (
	screenW, screenH = 640, 360

	baseAberration       = 0.6  // px at the corners, always on: a subtle "lens"
	transitionAberration = 5.0  // extra px at the midpoint of a transition
	hitKick              = 9.0  // px added by a hit
	pulseHalfLife        = 0.12 // seconds
	pulseMax             = 16.0
)

var kindKeys = []ebiten.Key{ebiten.KeyDigit1, ebiten.KeyDigit2, ebiten.KeyDigit3, ebiten.KeyDigit4}

// Game adapts the core to Ebitengine's Update/Draw/Layout loop.
type Game struct {
	director *transition.Director
	scenes   []scene.Scene
	shapes   []scene.Shape // reused every frame

	kind    transition.Kind
	easings []string
	easeIdx int

	transitionShaders map[transition.Kind]*ebiten.Shader
	aberrationShader  *ebiten.Shader
	fromImg, toImg    *ebiten.Image // offscreen scene targets
	composed          *ebiten.Image // transition output, input to post FX
	noiseImg          *ebiten.Image

	pulse        *postfx.Pulse
	aberrationOn bool
	time         float64
	err          error // a Draw-time failure, surfaced from the next Update
}

func newGame(rng *rand.Rand) (*Game, error) {
	scenes := scene.All()
	director, err := transition.NewDirector(len(scenes), 0)
	if err != nil {
		return nil, err
	}
	pulse, err := postfx.NewPulse(pulseHalfLife, pulseMax)
	if err != nil {
		return nil, err
	}
	nz, err := noise.Generate(rng, screenW, screenH, screenH/5, 4)
	if err != nil {
		return nil, err
	}

	g := &Game{
		director:          director,
		scenes:            scenes,
		kind:              transition.Wipe,
		easings:           ease.Names(),
		transitionShaders: map[transition.Kind]*ebiten.Shader{},
		fromImg:           ebiten.NewImage(screenW, screenH),
		toImg:             ebiten.NewImage(screenW, screenH),
		composed:          ebiten.NewImage(screenW, screenH),
		noiseImg:          ebiten.NewImageFromImage(nz),
		pulse:             pulse,
		aberrationOn:      true,
	}
	g.easeIdx = indexOf(g.easings, transition.DefaultSpec(g.kind).Easing)

	for _, k := range transition.Kinds() {
		src, err := shaders.Transition(k)
		if err != nil {
			return nil, err
		}
		if g.transitionShaders[k], err = ebiten.NewShader(src); err != nil {
			return nil, fmt.Errorf("compile %s shader: %w", k, err)
		}
	}
	if g.aberrationShader, err = ebiten.NewShader(shaders.Aberration()); err != nil {
		return nil, fmt.Errorf("compile aberration shader: %w", err)
	}
	return g, nil
}

func indexOf(names []string, want string) int {
	for i, n := range names {
		if n == want {
			return i
		}
	}
	return 0
}

// spec is the transition the next scene change will use.
func (g *Game) spec() transition.Spec {
	s := transition.DefaultSpec(g.kind)
	s.Easing = g.easings[g.easeIdx]
	s.Angle = 0.35
	return s
}

func (g *Game) Update() error {
	if g.err != nil {
		return g.err
	}
	// Ebitengine calls Update at a fixed TPS, so dt is constant; the core
	// still takes it as a parameter and never reads the clock itself.
	dt := 1 / float64(ebiten.TPS())
	g.time += dt

	if inpututil.IsKeyJustPressed(ebiten.KeyEscape) {
		return ebiten.Termination
	}
	for i, key := range kindKeys {
		if inpututil.IsKeyJustPressed(key) {
			g.kind = transition.Kinds()[i]
			g.easeIdx = indexOf(g.easings, transition.DefaultSpec(g.kind).Easing)
		}
	}
	if inpututil.IsKeyJustPressed(ebiten.KeyE) {
		g.easeIdx = (g.easeIdx + 1) % len(g.easings)
	}
	if inpututil.IsKeyJustPressed(ebiten.KeyC) {
		g.aberrationOn = !g.aberrationOn
	}
	if inpututil.IsKeyJustPressed(ebiten.KeyH) {
		g.pulse.Kick(hitKick)
	}
	step := 0
	if inpututil.IsKeyJustPressed(ebiten.KeySpace) || inpututil.IsKeyJustPressed(ebiten.KeyArrowRight) {
		step = 1
	}
	if inpututil.IsKeyJustPressed(ebiten.KeyArrowLeft) {
		step = len(g.scenes) - 1
	}
	if step != 0 {
		to := (g.director.Target() + step) % len(g.scenes)
		if err := g.director.Request(to, g.spec()); err != nil && !errors.Is(err, transition.ErrSameScene) {
			return err
		}
	}

	if _, err := g.director.Update(dt); err != nil {
		return err
	}
	return g.pulse.Update(dt)
}

func (g *Game) Draw(screen *ebiten.Image) {
	frame := g.director.Frame()
	if !frame.Active {
		g.drawScene(g.composed, frame.From)
	} else if err := g.drawTransition(frame); err != nil {
		g.err = err
		return
	}

	strength := 0.0
	if g.aberrationOn {
		strength = baseAberration + g.pulse.Value()
		if frame.Active {
			strength += transitionAberration * postfx.Bell(frame.Raw)
		}
	}
	if strength == 0 {
		screen.DrawImage(g.composed, nil)
	} else {
		op := &ebiten.DrawRectShaderOptions{Uniforms: map[string]any{"Strength": float32(strength)}}
		op.Images[0] = g.composed
		screen.DrawRectShader(screenW, screenH, g.aberrationShader, op)
	}
	g.drawHUD(screen, frame)
}

// drawTransition renders both scenes offscreen and blends them with the
// transition's shader into g.composed.
func (g *Game) drawTransition(frame transition.Frame) error {
	mask, err := transition.NewMask(frame.Spec, frame.Eased, screenW, screenH)
	if err != nil {
		return err
	}
	g.drawScene(g.fromImg, frame.From)
	g.drawScene(g.toImg, frame.To)
	op := &ebiten.DrawRectShaderOptions{Uniforms: mask.Uniforms()}
	op.Images[0] = g.fromImg
	op.Images[1] = g.toImg
	if mask.NeedsNoise() {
		op.Images[2] = g.noiseImg
	}
	g.composed.DrawRectShader(screenW, screenH, g.transitionShaders[mask.Kind], op)
	return nil
}

func (g *Game) drawScene(dst *ebiten.Image, index int) {
	sc := g.scenes[index]
	dst.Fill(sc.Background)
	g.shapes = sc.Build(g.shapes[:0], g.time, screenW, screenH)
	for _, s := range g.shapes {
		switch s.Kind {
		case scene.Rect:
			vector.DrawFilledRect(dst, float32(s.X), float32(s.Y), float32(s.W), float32(s.H), s.Color, false)
		case scene.Circle:
			vector.DrawFilledCircle(dst, float32(s.X), float32(s.Y), float32(s.R), s.Color, true)
		}
	}
}

func (g *Game) drawHUD(screen *ebiten.Image, frame transition.Frame) {
	status := g.scenes[frame.From].Name
	if frame.Active {
		status = fmt.Sprintf("%s -> %s  %3.0f%%", g.scenes[frame.From].Name, g.scenes[frame.To].Name, frame.Raw*100)
	}
	onOff := map[bool]string{true: "on", false: "off"}[g.aberrationOn]
	ebitenutil.DebugPrint(screen, fmt.Sprintf(
		"%s\n[1-4] transition: %s   [E] easing: %s\n[Space/arrows] change scene   [H] hit   [C] aberration: %s",
		status, g.kind, g.easings[g.easeIdx], onOff))
}

func (g *Game) Layout(_, _ int) (int, int) { return screenW, screenH }
