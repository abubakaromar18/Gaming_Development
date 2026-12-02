package leaderboard

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func TestRulesValidateRejectsBadConfig(t *testing.T) {
	r := DefaultRules()
	r.Capacity = 0
	r.NameMaxRunes = 1
	err := r.Validate()
	if err == nil {
		t.Fatal("expected an error")
	}
	for _, want := range []string{"capacity", "maximum name length"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q does not mention %q", err, want)
		}
	}
	if err := DefaultRules().Validate(); err != nil {
		t.Errorf("default rules invalid: %v", err)
	}
}

func TestNormalizeName(t *testing.T) {
	if got := NormalizeName("  ACE \t  pilot\n"); got != "ACE pilot" {
		t.Errorf("got %q", got)
	}
}

func TestCheckAcceptsAndNormalizes(t *testing.T) {
	s, err := DefaultRules().Check(Submission{Player: "  Zoë   K ", Score: 1200, RunDuration: 30 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	if s.Player != "Zoë K" {
		t.Errorf("player = %q", s.Player)
	}
}

func TestCheckRejections(t *testing.T) {
	ok := Submission{Player: "ace", Score: 100, RunDuration: 10 * time.Second}
	cases := []struct {
		name   string
		mutate func(*Submission)
		field  string
		substr string
	}{
		{"name too short", func(s *Submission) { s.Player = "ab" }, "player", "3 to 16"},
		{"name too long", func(s *Submission) { s.Player = strings.Repeat("x", 17) }, "player", "3 to 16"},
		{"name only spaces", func(s *Submission) { s.Player = "     " }, "player", "3 to 16"},
		{"name punctuation only", func(s *Submission) { s.Player = "---" }, "player", "letter or digit"},
		{"name control char", func(s *Submission) { s.Player = "ace\x00x" }, "player", "must not contain"},
		{"name markup", func(s *Submission) { s.Player = "<b>ace</b>" }, "player", "must not contain"},
		{"name invalid utf8", func(s *Submission) { s.Player = "ac\xffe" }, "player", "UTF-8"},
		{"negative score", func(s *Submission) { s.Score = -1 }, "score", "between"},
		{"score too high", func(s *Submission) { s.Score = 1_000_000_000; s.RunDuration = 100 * time.Hour }, "score", "between"},
		{"run too short", func(s *Submission) { s.RunDuration = 500 * time.Millisecond }, "runDuration", "at least"},
		{"implausible rate", func(s *Submission) { s.Score = 60_000; s.RunDuration = 10 * time.Second }, "score", "points per second"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := ok
			tc.mutate(&s)
			_, err := DefaultRules().Check(s)
			var ve *ValidationError
			if !errors.As(err, &ve) {
				t.Fatalf("expected *ValidationError, got %v", err)
			}
			for _, p := range ve.Problems {
				if p.Field == tc.field && strings.Contains(p.Message, tc.substr) {
					return
				}
			}
			t.Errorf("no %s problem containing %q in %v", tc.field, tc.substr, ve.Problems)
		})
	}
}

func TestCheckReportsAllProblemsAtOnce(t *testing.T) {
	_, err := DefaultRules().Check(Submission{Player: "x", Score: -5, RunDuration: 0})
	var ve *ValidationError
	if !errors.As(err, &ve) || len(ve.Problems) != 3 {
		t.Fatalf("want 3 problems, got %v", err)
	}
}

func TestPlausibilityCheckCanBeDisabled(t *testing.T) {
	r := DefaultRules()
	r.MaxPointsPerSecond = 0
	if _, err := r.Check(Submission{Player: "ace", Score: 900_000, RunDuration: time.Second}); err != nil {
		t.Fatal(err)
	}
}

func TestValidBoardName(t *testing.T) {
	for _, name := range []string{"arcade", "level-1", "2026-weekly", strings.Repeat("a", 32)} {
		if !ValidBoardName(name) {
			t.Errorf("%q should be valid", name)
		}
	}
	for _, name := range []string{"", "-x", "Arcade", "a b", "a/b", "..", strings.Repeat("a", 33)} {
		if ValidBoardName(name) {
			t.Errorf("%q should be invalid", name)
		}
	}
}
