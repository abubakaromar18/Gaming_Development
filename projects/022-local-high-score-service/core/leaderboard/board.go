package leaderboard

import (
	"sort"
	"strings"
	"time"
)

// Entry is one player's best run on a board.
type Entry struct {
	Player      string
	Score       int64
	RunDuration time.Duration
	// AchievedAt is when the score was submitted, as supplied by the caller.
	AchievedAt time.Time
	// Seq is a per-board sequence number assigned on insertion. It is the
	// final tie-breaker, so two entries never compare as equal even when
	// they share a score and a timestamp.
	Seq uint64
}

// ranksAbove is the board's total order: higher score first; on a tie, the
// score reached first wins (the arcade convention that you have to *beat* a
// score to pass it, not just match it); on an identical timestamp, the lower
// sequence number wins.
func ranksAbove(a, b Entry) bool {
	if a.Score != b.Score {
		return a.Score > b.Score
	}
	if !a.AchievedAt.Equal(b.AchievedAt) {
		return a.AchievedAt.Before(b.AchievedAt)
	}
	return a.Seq < b.Seq
}

// Ranked pairs an entry with its 1-based position on the board.
type Ranked struct {
	Rank int
	Entry
}

// Outcome says what a valid submission did to the board.
type Outcome int

const (
	// OutcomeNewEntry: the player was not on the board and now is.
	OutcomeNewEntry Outcome = iota + 1
	// OutcomeImproved: the player beat their personal best.
	OutcomeImproved
	// OutcomeNotImproved: the player is on the board with a score at least
	// as high; the board is unchanged.
	OutcomeNotImproved
	// OutcomeBelowCutoff: the board is full and the score does not reach it.
	OutcomeBelowCutoff
)

func (o Outcome) String() string {
	switch o {
	case OutcomeNewEntry:
		return "new_entry"
	case OutcomeImproved:
		return "improved"
	case OutcomeNotImproved:
		return "not_improved"
	case OutcomeBelowCutoff:
		return "below_cutoff"
	default:
		return "unknown"
	}
}

// MarshalText makes outcomes encode as their names in JSON.
func (o Outcome) MarshalText() ([]byte, error) { return []byte(o.String()), nil }

// Changed reports whether the outcome modified the board.
func (o Outcome) Changed() bool { return o == OutcomeNewEntry || o == OutcomeImproved }

// Result is the effect of a valid submission.
type Result struct {
	Outcome Outcome
	// Standing is the player's place after the submission, or nil when the
	// player is not on the board.
	Standing *Ranked
}

// Board is a single leaderboard that keeps one entry (the personal best) per
// player, sorted best first and capped at Rules.Capacity.
//
// A Board is not safe for concurrent use; the service layer serializes access.
type Board struct {
	rules   Rules
	entries []Entry          // sorted by ranksAbove, best first
	best    map[string]Entry // player key -> the entry stored in entries
	nextSeq uint64
}

// NewBoard returns an empty board, or an error if the rules are invalid.
func NewBoard(rules Rules) (*Board, error) {
	if err := rules.Validate(); err != nil {
		return nil, err
	}
	return &Board{rules: rules, best: make(map[string]Entry)}, nil
}

// playerKey makes names case-insensitive, so "Ace" and "ACE" are one player.
func playerKey(name string) string { return strings.ToLower(NormalizeName(name)) }

// Len returns the number of entries on the board.
func (b *Board) Len() int { return len(b.entries) }

// Rules returns the rules the board enforces.
func (b *Board) Rules() Rules { return b.rules }

// Submit validates s and applies it as achieved at the given time. A
// *ValidationError leaves the board untouched.
func (b *Board) Submit(s Submission, at time.Time) (Result, error) {
	s, err := b.rules.Check(s)
	if err != nil {
		return Result{}, err
	}
	key := playerKey(s.Player)
	prev, hadPrev := b.best[key]
	if hadPrev && s.Score <= prev.Score {
		// Matching your own best is not an improvement; keeping the older
		// entry also keeps its earlier timestamp, which ranks higher.
		r := Ranked{Rank: b.indexOf(prev) + 1, Entry: prev}
		return Result{Outcome: OutcomeNotImproved, Standing: &r}, nil
	}

	e := Entry{
		Player:      s.Player,
		Score:       s.Score,
		RunDuration: s.RunDuration,
		AchievedAt:  at.UTC(),
		Seq:         b.nextSeq + 1,
	}
	if hadPrev {
		// Removing the old entry frees a slot above the cutoff, so the new,
		// strictly better entry always fits.
		b.removeAt(b.indexOf(prev))
	}
	i := b.insertionIndex(e)
	if i >= b.rules.Capacity {
		return Result{Outcome: OutcomeBelowCutoff}, nil
	}

	b.nextSeq = e.Seq
	b.entries = append(b.entries, Entry{})
	copy(b.entries[i+1:], b.entries[i:])
	b.entries[i] = e
	b.best[key] = e
	if len(b.entries) > b.rules.Capacity {
		evicted := b.entries[len(b.entries)-1]
		b.entries = b.entries[:len(b.entries)-1]
		delete(b.best, playerKey(evicted.Player))
	}

	outcome := OutcomeNewEntry
	if hadPrev {
		outcome = OutcomeImproved
	}
	return Result{Outcome: outcome, Standing: &Ranked{Rank: i + 1, Entry: e}}, nil
}

// Top returns up to limit entries starting at the 0-based offset.
func (b *Board) Top(offset, limit int) []Ranked {
	if offset < 0 {
		offset = 0
	}
	if limit < 0 || offset >= len(b.entries) {
		return []Ranked{}
	}
	end := min(offset+limit, len(b.entries))
	out := make([]Ranked, 0, end-offset)
	for i := offset; i < end; i++ {
		out = append(out, Ranked{Rank: i + 1, Entry: b.entries[i]})
	}
	return out
}

// Standing returns a player's place on the board. Lookup is case-insensitive.
func (b *Board) Standing(player string) (Ranked, bool) {
	e, ok := b.best[playerKey(player)]
	if !ok {
		return Ranked{}, false
	}
	return Ranked{Rank: b.indexOf(e) + 1, Entry: e}, true
}

// insertionIndex is where e belongs: the first slot whose entry does not rank
// above it. Binary search keeps this O(log n).
func (b *Board) insertionIndex(e Entry) int {
	return sort.Search(len(b.entries), func(j int) bool { return !ranksAbove(b.entries[j], e) })
}

// indexOf finds an entry known to be on the board. Because ranksAbove is a
// strict total order, its insertion index is its own position.
func (b *Board) indexOf(e Entry) int { return b.insertionIndex(e) }

func (b *Board) removeAt(i int) {
	delete(b.best, playerKey(b.entries[i].Player))
	b.entries = append(b.entries[:i], b.entries[i+1:]...)
}
