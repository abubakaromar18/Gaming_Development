module github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/game

go 1.22

require (
	github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx v0.0.0
	github.com/hajimehoshi/ebiten/v2 v2.8.8
)

// The game reuses the core, shaders and scenes from the parent module.
replace github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx => ../
