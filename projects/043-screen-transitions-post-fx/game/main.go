// Command game is the interactive Ebitengine demo: three procedural scenes,
// four shader transitions between them, and a chromatic aberration pass that
// reacts to transitions and "hits". All timing and effect math lives in the
// parent module; this package reads keys, uploads uniforms and draws.
//
//	go mod tidy && go run .
package main

import (
	"flag"
	"log"
	"math/rand"

	"github.com/hajimehoshi/ebiten/v2"
)

func main() {
	seed := flag.Int64("seed", 43, "seed for the dissolve noise texture")
	flag.Parse()

	g, err := newGame(rand.New(rand.NewSource(*seed)))
	if err != nil {
		log.Fatal(err)
	}
	ebiten.SetWindowSize(screenW*2, screenH*2)
	ebiten.SetWindowTitle("043 Screen Transitions & Post FX")
	if err := ebiten.RunGame(g); err != nil {
		log.Fatal(err)
	}
}
