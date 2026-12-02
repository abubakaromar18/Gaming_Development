package leaderboard

import (
	"fmt"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// Submission is a score a client claims to have earned.
type Submission struct {
	Player      string
	Score       int64
	RunDuration time.Duration
}

// FieldError describes one problem with one field of a submission.
type FieldError struct {
	Field   string `json:"field"`
	Message string `json:"message"`
}

// ValidationError lists every problem found in a submission. Reporting all of
// them at once lets a client fix its request in a single round trip.
type ValidationError struct {
	Problems []FieldError
}

func (e *ValidationError) Error() string {
	parts := make([]string, len(e.Problems))
	for i, p := range e.Problems {
		parts[i] = p.Field + ": " + p.Message
	}
	return "invalid submission: " + strings.Join(parts, "; ")
}

// NormalizeName trims a player name and collapses each run of whitespace into
// one space, so "  ACE   pilot " and "ACE pilot" are the same name.
func NormalizeName(raw string) string {
	return strings.Join(strings.Fields(raw), " ")
}

// Check validates a submission and returns it with its name normalized.
// The error, if any, is a *ValidationError.
func (r Rules) Check(s Submission) (Submission, error) {
	s.Player = NormalizeName(s.Player)
	var problems []FieldError
	if msg := r.checkName(s.Player); msg != "" {
		problems = append(problems, FieldError{Field: "player", Message: msg})
	}
	if s.Score < 0 || s.Score > r.MaxScore {
		problems = append(problems, FieldError{
			Field:   "score",
			Message: fmt.Sprintf("must be between 0 and %d", r.MaxScore),
		})
	}
	durationOK := true
	if s.RunDuration < r.MinRunDuration {
		durationOK = false
		problems = append(problems, FieldError{
			Field:   "runDuration",
			Message: fmt.Sprintf("must be at least %s", r.MinRunDuration),
		})
	}
	// The plausibility check is a cheap anti-cheat heuristic: a client that
	// claims a million points for a three-second run is lying. It only runs
	// when the duration itself is valid, to avoid dividing by zero and to
	// avoid reporting the same root cause twice.
	if durationOK && s.RunDuration > 0 && r.MaxPointsPerSecond > 0 {
		rate := float64(s.Score) / s.RunDuration.Seconds()
		if rate > r.MaxPointsPerSecond {
			problems = append(problems, FieldError{
				Field: "score",
				Message: fmt.Sprintf("%.0f points per second exceeds the plausible maximum of %.0f",
					rate, r.MaxPointsPerSecond),
			})
		}
	}
	if len(problems) > 0 {
		return Submission{}, &ValidationError{Problems: problems}
	}
	return s, nil
}

// checkName returns a human-readable problem with an already-normalized name,
// or "" when it is acceptable.
func (r Rules) checkName(name string) string {
	if !utf8.ValidString(name) {
		return "must be valid UTF-8"
	}
	n := utf8.RuneCountInString(name)
	if n < r.NameMinRunes || n > r.NameMaxRunes {
		return fmt.Sprintf("must be %d to %d characters", r.NameMinRunes, r.NameMaxRunes)
	}
	alnum := false
	for _, c := range name {
		switch {
		case unicode.IsLetter(c) || unicode.IsDigit(c):
			alnum = true
		case c == ' ' || c == '_' || c == '-' || c == '.':
		default:
			return fmt.Sprintf("must not contain %q; use letters, digits, spaces, '_', '-' or '.'", c)
		}
	}
	if !alnum {
		return "must contain at least one letter or digit"
	}
	return ""
}

// ValidBoardName reports whether name is a usable board identifier: 1 to 32
// lowercase ASCII letters, digits and hyphens, starting with a letter or
// digit. Board names appear in URLs and file keys, so they are kept strict.
func ValidBoardName(name string) bool {
	if len(name) == 0 || len(name) > 32 || name[0] == '-' {
		return false
	}
	for i := 0; i < len(name); i++ {
		c := name[i]
		if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-') {
			return false
		}
	}
	return true
}
