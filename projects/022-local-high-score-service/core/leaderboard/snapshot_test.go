package leaderboard

import (
	"strings"
	"testing"
	"time"
)

func TestSnapshotRoundTrip(t *testing.T) {
	b := newBoard(t, 10)
	submit(t, b, "a", 100, epoch)
	submit(t, b, "b", 300, epoch)
	submit(t, b, "a", 200, epoch.Add(time.Second))

	restored, err := Restore(b.Rules(), b.Snapshot())
	if err != nil {
		t.Fatal(err)
	}
	assertOrder(t, restored, "b", "a")
	// Sequence numbers continue where they left off.
	r := submit(t, restored, "c", 50, epoch)
	if r.Standing.Seq != 4 {
		t.Errorf("seq = %d, want 4", r.Standing.Seq)
	}
}

func TestSnapshotIsACopy(t *testing.T) {
	b := newBoard(t, 10)
	submit(t, b, "a", 100, epoch)
	snap := b.Snapshot()
	snap.Entries[0].Score = 999
	if r, _ := b.Standing("a"); r.Score != 100 {
		t.Fatal("mutating a snapshot changed the board")
	}
}

func TestRestoreSortsAndTrimsToCapacity(t *testing.T) {
	snap := Snapshot{NextSeq: 3, Entries: []Entry{
		{Player: "low", Score: 1, AchievedAt: epoch, Seq: 1},
		{Player: "high", Score: 3, AchievedAt: epoch, Seq: 2},
		{Player: "mid", Score: 2, AchievedAt: epoch, Seq: 3},
	}}
	r := DefaultRules()
	r.Capacity = 2
	b, err := Restore(r, snap)
	if err != nil {
		t.Fatal(err)
	}
	assertOrder(t, b, "high", "mid")
	if _, ok := b.Standing("low"); ok {
		t.Error("trimmed player still indexed")
	}
}

func TestRestoreRejectsCorruptData(t *testing.T) {
	e := func(p string, seq uint64) Entry { return Entry{Player: p, Score: 1, AchievedAt: epoch, Seq: seq} }
	cases := map[string]struct {
		snap Snapshot
		want string
	}{
		"duplicate player": {Snapshot{NextSeq: 2, Entries: []Entry{e("ace", 1), e("ACE", 2)}}, "duplicate player"},
		"duplicate seq":    {Snapshot{NextSeq: 2, Entries: []Entry{e("ace", 1), e("bob", 1)}}, "duplicate sequence"},
		"seq too high":     {Snapshot{NextSeq: 1, Entries: []Entry{e("ace", 2)}}, "outside"},
		"zero seq":         {Snapshot{NextSeq: 1, Entries: []Entry{e("ace", 0)}}, "outside"},
		"bad name":         {Snapshot{NextSeq: 1, Entries: []Entry{e("<script>", 1)}}, "must not contain"},
		"unnormalized":     {Snapshot{NextSeq: 1, Entries: []Entry{e(" ace", 1)}}, "not normalized"},
		"negative score":   {Snapshot{NextSeq: 1, Entries: []Entry{{Player: "ace", Score: -1, Seq: 1}}}, "negative"},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			_, err := Restore(DefaultRules(), tc.snap)
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("err = %v, want mention of %q", err, tc.want)
			}
		})
	}
}
