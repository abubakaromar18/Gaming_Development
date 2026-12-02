package leaderboard

import (
	"errors"
	"testing"
	"time"
)

var epoch = time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)

func newBoard(t testing.TB, capacity int) *Board {
	t.Helper()
	r := DefaultRules()
	r.Capacity = capacity
	r.NameMinRunes = 1 // lets tests use short names like "a"
	b, err := NewBoard(r)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func submit(t testing.TB, b *Board, player string, score int64, at time.Time) Result {
	t.Helper()
	res, err := b.Submit(Submission{Player: player, Score: score, RunDuration: time.Minute}, at)
	if err != nil {
		t.Fatalf("submit %s %d: %v", player, score, err)
	}
	return res
}

func players(rs []Ranked) []string {
	out := make([]string, len(rs))
	for i, r := range rs {
		out[i] = r.Player
	}
	return out
}

func assertOrder(t *testing.T, b *Board, want ...string) {
	t.Helper()
	got := players(b.Top(0, b.Len()))
	if len(got) != len(want) {
		t.Fatalf("order = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("order = %v, want %v", got, want)
		}
	}
}

func TestHigherScoreRanksFirst(t *testing.T) {
	b := newBoard(t, 10)
	submit(t, b, "low", 100, epoch)
	submit(t, b, "high", 300, epoch.Add(time.Second))
	submit(t, b, "mid", 200, epoch.Add(2*time.Second))
	assertOrder(t, b, "high", "mid", "low")
}

func TestTieGoesToWhoeverScoredFirst(t *testing.T) {
	b := newBoard(t, 10)
	submit(t, b, "later", 500, epoch.Add(time.Minute))
	submit(t, b, "first", 500, epoch)
	assertOrder(t, b, "first", "later")
}

func TestIdenticalTimestampFallsBackToSubmissionOrder(t *testing.T) {
	b := newBoard(t, 10)
	submit(t, b, "one", 500, epoch)
	res := submit(t, b, "two", 500, epoch)
	assertOrder(t, b, "one", "two")
	if res.Standing.Rank != 2 {
		t.Errorf("rank = %d, want 2", res.Standing.Rank)
	}
}

func TestPersonalBestReplacesOnlyWhenBeaten(t *testing.T) {
	b := newBoard(t, 10)
	if r := submit(t, b, "ace", 100, epoch); r.Outcome != OutcomeNewEntry {
		t.Fatalf("outcome = %s", r.Outcome)
	}
	r := submit(t, b, "ACE", 100, epoch.Add(time.Second))
	if r.Outcome != OutcomeNotImproved || !r.Standing.AchievedAt.Equal(epoch) {
		t.Fatalf("matching a best should keep the original: %+v", r)
	}
	r = submit(t, b, "Ace", 150, epoch.Add(2*time.Second))
	if r.Outcome != OutcomeImproved || r.Standing.Score != 150 {
		t.Fatalf("outcome = %s", r.Outcome)
	}
	if b.Len() != 1 {
		t.Fatalf("one player should have one entry, got %d", b.Len())
	}
	if r.Standing.Player != "Ace" {
		t.Errorf("display name should follow the latest best, got %q", r.Standing.Player)
	}
}

func TestImprovementMovesPlayerUp(t *testing.T) {
	b := newBoard(t, 10)
	submit(t, b, "a", 300, epoch)
	submit(t, b, "b", 200, epoch)
	submit(t, b, "c", 100, epoch)
	r := submit(t, b, "c", 250, epoch.Add(time.Second))
	if r.Standing.Rank != 2 {
		t.Errorf("rank = %d, want 2", r.Standing.Rank)
	}
	assertOrder(t, b, "a", "c", "b")
}

func TestCapacityEvictsLowestAndRejectsBelowCutoff(t *testing.T) {
	b := newBoard(t, 3)
	submit(t, b, "a", 300, epoch)
	submit(t, b, "b", 200, epoch)
	submit(t, b, "c", 100, epoch)

	if r := submit(t, b, "d", 100, epoch.Add(time.Second)); r.Outcome != OutcomeBelowCutoff || r.Standing != nil {
		t.Fatalf("a tie that came later should not reach the cutoff: %+v", r)
	}
	if r := submit(t, b, "e", 150, epoch.Add(time.Second)); r.Outcome != OutcomeNewEntry || r.Standing.Rank != 3 {
		t.Fatalf("got %+v", r)
	}
	assertOrder(t, b, "a", "b", "e")
	if _, ok := b.Standing("c"); ok {
		t.Error("evicted player still has a standing")
	}
	// An evicted player is a new entry again once they beat the cutoff.
	if r := submit(t, b, "c", 400, epoch.Add(2*time.Second)); r.Outcome != OutcomeNewEntry || r.Standing.Rank != 1 {
		t.Fatalf("got %+v", r)
	}
}

func TestBelowCutoffDoesNotConsumeSequence(t *testing.T) {
	b := newBoard(t, 1)
	submit(t, b, "a", 300, epoch)
	submit(t, b, "b", 100, epoch)
	if got := b.Snapshot().NextSeq; got != 1 {
		t.Errorf("NextSeq = %d, want 1", got)
	}
}

func TestInvalidSubmissionLeavesBoardUntouched(t *testing.T) {
	b := newBoard(t, 10)
	_, err := b.Submit(Submission{Player: "?", Score: 10, RunDuration: time.Minute}, epoch)
	var ve *ValidationError
	if !errors.As(err, &ve) {
		t.Fatalf("err = %v", err)
	}
	if b.Len() != 0 {
		t.Fatal("board changed")
	}
}

func TestTopPaging(t *testing.T) {
	b := newBoard(t, 10)
	for i, p := range []string{"p1", "p2", "p3", "p4", "p5"} {
		submit(t, b, p, int64(500-i*100), epoch)
	}
	page := b.Top(1, 2)
	if len(page) != 2 || page[0].Rank != 2 || page[0].Player != "p2" || page[1].Player != "p3" {
		t.Fatalf("page = %+v", page)
	}
	if got := b.Top(4, 10); len(got) != 1 || got[0].Rank != 5 {
		t.Fatalf("tail = %+v", got)
	}
	if got := b.Top(10, 10); len(got) != 0 {
		t.Fatalf("past end = %+v", got)
	}
	if got := b.Top(-3, 1); len(got) != 1 || got[0].Rank != 1 {
		t.Fatalf("negative offset = %+v", got)
	}
}

func TestStandingIsCaseAndWhitespaceInsensitive(t *testing.T) {
	b := newBoard(t, 10)
	submit(t, b, "Top Gun", 900, epoch)
	submit(t, b, "Maverick", 950, epoch)
	r, ok := b.Standing("  top   GUN ")
	if !ok || r.Rank != 2 || r.Score != 900 {
		t.Fatalf("standing = %+v, %v", r, ok)
	}
}

func TestSubmitStoresUTC(t *testing.T) {
	b := newBoard(t, 10)
	loc := time.FixedZone("UTC-6", -6*3600)
	r := submit(t, b, "ace", 10, epoch.In(loc))
	if r.Standing.AchievedAt.Location() != time.UTC {
		t.Errorf("location = %v", r.Standing.AchievedAt.Location())
	}
}

func TestOutcomeStrings(t *testing.T) {
	for o, want := range map[Outcome]string{
		OutcomeNewEntry: "new_entry", OutcomeImproved: "improved",
		OutcomeNotImproved: "not_improved", OutcomeBelowCutoff: "below_cutoff", 0: "unknown",
	} {
		if o.String() != want {
			t.Errorf("%d.String() = %q, want %q", o, o, want)
		}
	}
	if !OutcomeImproved.Changed() || OutcomeNotImproved.Changed() {
		t.Error("Changed() wrong")
	}
}
