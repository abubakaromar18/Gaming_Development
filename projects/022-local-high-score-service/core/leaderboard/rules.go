// Package leaderboard is the pure core of the high score service: validation
// rules, ranking with deterministic tie-breaking, personal-best tracking and
// capacity limits. It does no I/O and never reads the clock; callers pass the
// time a score was achieved, which keeps every behavior reproducible in tests.
package leaderboard

import (
	"errors"
	"fmt"
	"time"
)

// Rules configures what a board accepts and how many entries it keeps.
type Rules struct {
	// Capacity is the number of entries a board keeps. Lower-ranked entries
	// are evicted once it is full.
	Capacity int
	// NameMinRunes and NameMaxRunes bound a player name's length in runes
	// (after whitespace normalization), not bytes, so "Zoë" counts as 3.
	NameMinRunes int
	NameMaxRunes int
	// MaxScore is the highest score accepted. Scores are never negative.
	MaxScore int64
	// MinRunDuration rejects runs too short to have been played.
	MinRunDuration time.Duration
	// MaxPointsPerSecond rejects scores that could not have been earned in the
	// reported run time. Zero disables the check.
	MaxPointsPerSecond float64
}

// DefaultRules returns rules suited to a typical arcade game.
func DefaultRules() Rules {
	return Rules{
		Capacity:           100,
		NameMinRunes:       3,
		NameMaxRunes:       16,
		MaxScore:           999_999_999,
		MinRunDuration:     time.Second,
		MaxPointsPerSecond: 5_000,
	}
}

// Validate reports configuration mistakes, so a bad config fails at startup
// instead of silently accepting or rejecting every submission.
func (r Rules) Validate() error {
	var errs []error
	if r.Capacity < 1 {
		errs = append(errs, fmt.Errorf("capacity must be at least 1, got %d", r.Capacity))
	}
	if r.NameMinRunes < 1 {
		errs = append(errs, fmt.Errorf("minimum name length must be at least 1, got %d", r.NameMinRunes))
	}
	if r.NameMaxRunes < r.NameMinRunes {
		errs = append(errs, fmt.Errorf("maximum name length %d is below minimum %d", r.NameMaxRunes, r.NameMinRunes))
	}
	if r.MaxScore < 0 {
		errs = append(errs, fmt.Errorf("max score must not be negative, got %d", r.MaxScore))
	}
	if r.MinRunDuration < 0 {
		errs = append(errs, fmt.Errorf("minimum run duration must not be negative, got %s", r.MinRunDuration))
	}
	if r.MaxPointsPerSecond < 0 {
		errs = append(errs, fmt.Errorf("max points per second must not be negative, got %g", r.MaxPointsPerSecond))
	}
	return errors.Join(errs...)
}
