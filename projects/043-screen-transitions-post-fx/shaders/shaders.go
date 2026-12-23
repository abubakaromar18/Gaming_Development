// Package shaders embeds the Kage sources for every transition and the
// aberration pass. It depends only on the standard library and the core, so
// the shader sources can be checked by tests without Ebitengine installed;
// the game module compiles them with ebiten.NewShader.
package shaders

import (
	"embed"
	"fmt"

	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/transition"
)

//go:embed *.kage
var files embed.FS

// Transition returns the Kage source for a transition kind.
func Transition(k transition.Kind) ([]byte, error) {
	src, err := files.ReadFile(k.String() + ".kage")
	if err != nil {
		return nil, fmt.Errorf("shaders: no shader for %s: %w", k, err)
	}
	return src, nil
}

// Aberration returns the Kage source for the chromatic aberration pass.
func Aberration() []byte {
	src, err := files.ReadFile("aberration.kage")
	if err != nil {
		panic(err) // embedded at build time; missing means a broken build
	}
	return src
}
