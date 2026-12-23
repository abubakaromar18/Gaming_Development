package transition

import (
	"errors"
	"fmt"
	"math"

	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/ease"
)

// ErrSameScene is returned when a transition is requested to the scene that is
// already showing and nothing else is queued.
var ErrSameScene = errors.New("transition: already on that scene")

// EventKind says what happened during an Update.
type EventKind int

const (
	// Started fires on the frame a transition begins.
	Started EventKind = iota
	// Finished fires when the new scene is fully showing and becomes current.
	Finished
)

func (k EventKind) String() string {
	if k == Started {
		return "started"
	}
	return "finished"
}

// Event is emitted by Director.Update so the game can react (start music,
// unload the old scene, enable input) without polling.
type Event struct {
	Kind     EventKind
	From, To int
}

// Frame is the director's state for rendering one frame.
type Frame struct {
	Active   bool    // false: draw only From
	From, To int     // scene indices; equal when idle
	Spec     Spec    // the running transition (zero when idle)
	Raw      float64 // linear progress 0..1
	Eased    float64 // progress after the spec's easing curve
}

type run struct {
	spec     Spec
	curve    ease.Func
	from, to int
	elapsed  float64
}

type request struct {
	to   int
	spec Spec
}

// Director owns which scene is showing and sequences transitions between
// scenes. It is a small state machine (idle ⇄ transitioning) driven only by
// the dt you pass to Update, so it is deterministic and trivially testable.
//
// Requests made while a transition is running are queued in a single slot
// (the latest request wins), which is what players expect when they mash
// "next": the screen finishes one clean transition, then heads to wherever
// they ended up, instead of stuttering or replaying a long queue.
type Director struct {
	scenes  int
	current int
	active  *run
	pending *request
}

// NewDirector creates a director over sceneCount scenes, showing start.
func NewDirector(sceneCount, start int) (*Director, error) {
	if sceneCount <= 0 {
		return nil, fmt.Errorf("transition: need at least one scene, got %d", sceneCount)
	}
	if start < 0 || start >= sceneCount {
		return nil, fmt.Errorf("transition: start scene %d out of range [0, %d)", start, sceneCount)
	}
	return &Director{scenes: sceneCount, current: start}, nil
}

// Current is the scene fully showing (the From side while transitioning).
func (d *Director) Current() int { return d.current }

// Target is the scene the director will end up on once everything queued has
// played: use it to compute "next scene" so repeated presses advance.
func (d *Director) Target() int {
	switch {
	case d.pending != nil:
		return d.pending.to
	case d.active != nil:
		return d.active.to
	}
	return d.current
}

// Request asks for a transition to scene `to`. It starts on the next Update.
func (d *Director) Request(to int, spec Spec) error {
	if to < 0 || to >= d.scenes {
		return fmt.Errorf("transition: scene %d out of range [0, %d)", to, d.scenes)
	}
	if err := spec.Validate(); err != nil {
		return err
	}
	if d.active == nil && d.pending == nil && to == d.current {
		return ErrSameScene
	}
	d.pending = &request{to: to, spec: spec}
	return nil
}

// Update advances time by dt seconds and returns what happened, in order.
// Time left over when a transition ends carries into a queued one, so the
// result doesn't depend on how dt is sliced.
func (d *Director) Update(dt float64) ([]Event, error) {
	if dt < 0 || math.IsNaN(dt) || math.IsInf(dt, 0) {
		return nil, fmt.Errorf("transition: dt %v must be a finite, non-negative number", dt)
	}
	var events []Event
	for {
		if d.active == nil {
			ev, ok := d.startPending()
			if !ok {
				return events, nil
			}
			events = append(events, ev)
		}
		d.active.elapsed += dt
		if d.active.elapsed < d.active.spec.Duration {
			return events, nil
		}
		dt = d.active.elapsed - d.active.spec.Duration
		events = append(events, Event{Kind: Finished, From: d.active.from, To: d.active.to})
		d.current = d.active.to
		d.active = nil
	}
}

// startPending promotes the queued request, dropping it if it would go
// nowhere (the queue pointed back at the scene we just arrived on).
func (d *Director) startPending() (Event, bool) {
	req := d.pending
	d.pending = nil
	if req == nil || req.to == d.current {
		return Event{}, false
	}
	curve, _ := ease.Get(req.spec.Easing) // validated in Request
	d.active = &run{spec: req.spec, curve: curve, from: d.current, to: req.to}
	return Event{Kind: Started, From: d.current, To: req.to}, true
}

// Frame reports what to draw right now.
func (d *Director) Frame() Frame {
	if d.active == nil {
		return Frame{From: d.current, To: d.current}
	}
	raw := d.active.elapsed / d.active.spec.Duration
	return Frame{
		Active: true,
		From:   d.active.from,
		To:     d.active.to,
		Spec:   d.active.spec,
		Raw:    raw,
		Eased:  d.active.curve(raw),
	}
}
