package leaderboard

import (
	"fmt"
	"math/rand/v2"
	"sort"
	"testing"
	"time"
)

// TestBoardMatchesReferenceModel drives boards with seeded random submissions
// and compares them against a brute-force model: "keep every player's first
// best score, sort them, take the top Capacity." The board never stores
// evicted entries, so this only holds because its cutoff never goes down:
// once full, entries are only ever replaced by better ones. A player whose
// best was evicted therefore can't sneak back in with a lower score.
func TestBoardMatchesReferenceModel(t *testing.T) {
	for seed := uint64(1); seed <= 25; seed++ {
		t.Run(fmt.Sprintf("seed=%d", seed), func(t *testing.T) {
			rng := rand.New(rand.NewPCG(seed, seed*7919))
			capacity := 1 + rng.IntN(12)
			b := newBoard(t, capacity)

			type best struct {
				player string
				score  int64
				at     time.Time
			}
			model := map[string]best{}
			now := epoch
			for i := 0; i < 400; i++ {
				now = now.Add(time.Duration(1+rng.IntN(1000)) * time.Millisecond)
				player := fmt.Sprintf("player%02d", rng.IntN(30))
				score := int64(rng.IntN(50)) * 10 // coarse scores force many ties
				if _, err := b.Submit(Submission{Player: player, Score: score, RunDuration: time.Minute}, now); err != nil {
					t.Fatal(err)
				}
				if m, ok := model[player]; !ok || score > m.score {
					model[player] = best{player, score, now}
				}
				checkInvariants(t, b)
			}

			want := make([]best, 0, len(model))
			for _, m := range model {
				want = append(want, m)
			}
			sort.Slice(want, func(i, j int) bool {
				if want[i].score != want[j].score {
					return want[i].score > want[j].score
				}
				return want[i].at.Before(want[j].at)
			})
			want = want[:min(len(want), capacity)]

			got := b.Top(0, capacity)
			if len(got) != len(want) {
				t.Fatalf("len = %d, want %d", len(got), len(want))
			}
			for i := range want {
				if got[i].Player != want[i].player || got[i].Score != want[i].score || !got[i].AchievedAt.Equal(want[i].at) {
					t.Fatalf("rank %d = %s/%d, want %s/%d", i+1, got[i].Player, got[i].Score, want[i].player, want[i].score)
				}
			}
		})
	}
}

func checkInvariants(t *testing.T, b *Board) {
	t.Helper()
	if b.Len() > b.rules.Capacity {
		t.Fatalf("len %d exceeds capacity %d", b.Len(), b.rules.Capacity)
	}
	if len(b.best) != b.Len() {
		t.Fatalf("index has %d players, board has %d entries", len(b.best), b.Len())
	}
	for i, e := range b.entries {
		if i > 0 && !ranksAbove(b.entries[i-1], e) {
			t.Fatalf("entries %d and %d out of order", i-1, i)
		}
		if b.best[playerKey(e.Player)] != e {
			t.Fatalf("index out of sync for %q", e.Player)
		}
	}
}

func BenchmarkSubmit(b *testing.B) {
	for _, capacity := range []int{100, 1_000, 10_000} {
		b.Run(fmt.Sprintf("capacity=%d", capacity), func(b *testing.B) {
			board := newBoard(b, capacity)
			rng := rand.New(rand.NewPCG(42, 42))
			names := make([]string, capacity*2)
			for i := range names {
				names[i] = fmt.Sprintf("player%05d", i)
			}
			now := epoch
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				now = now.Add(time.Millisecond)
				s := Submission{Player: names[rng.IntN(len(names))], Score: int64(rng.IntN(1_000_000)), RunDuration: time.Hour}
				if _, err := board.Submit(s, now); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}
