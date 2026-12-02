package service

import (
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/abubakaromar18/gaming_development/projects/022-local-high-score-service/core/leaderboard"
)

// memStore is an in-memory Store whose saves can be made to fail.
type memStore struct {
	mu      sync.Mutex
	data    map[string]leaderboard.Snapshot
	failErr error
	saves   int
}

func (m *memStore) Load() (map[string]leaderboard.Snapshot, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := map[string]leaderboard.Snapshot{}
	for k, v := range m.data {
		out[k] = v
	}
	return out, nil
}

func (m *memStore) Save(d map[string]leaderboard.Snapshot) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.failErr != nil {
		return m.failErr
	}
	m.saves++
	m.data = d
	return nil
}

// fakeClock advances one second per call.
func fakeClock() Clock {
	var mu sync.Mutex
	t := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	return func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		t = t.Add(time.Second)
		return t
	}
}

func newService(t *testing.T, store *memStore, maxBoards int) *Service {
	t.Helper()
	s, err := New(Config{Rules: leaderboard.DefaultRules(), MaxBoards: maxBoards}, store, fakeClock())
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func sub(player string, score int64) leaderboard.Submission {
	return leaderboard.Submission{Player: player, Score: score, RunDuration: time.Minute}
}

func TestSubmitCreatesBoardAndPersists(t *testing.T) {
	store := &memStore{}
	s := newService(t, store, 4)
	res, err := s.Submit("arcade", sub("ace", 500))
	if err != nil {
		t.Fatal(err)
	}
	if res.Outcome != leaderboard.OutcomeNewEntry || res.Standing.Rank != 1 {
		t.Fatalf("res = %+v", res)
	}
	if store.saves != 1 || len(store.data["arcade"].Entries) != 1 {
		t.Fatalf("not persisted: %+v", store.data)
	}
	if got := s.Boards(); len(got) != 1 || got[0] != (BoardSummary{Name: "arcade", Entries: 1}) {
		t.Fatalf("boards = %+v", got)
	}
}

func TestUnchangedOutcomesDoNotSave(t *testing.T) {
	store := &memStore{}
	s := newService(t, store, 4)
	if _, err := s.Submit("arcade", sub("ace", 500)); err != nil {
		t.Fatal(err)
	}
	res, err := s.Submit("arcade", sub("ace", 400))
	if err != nil || res.Outcome != leaderboard.OutcomeNotImproved {
		t.Fatalf("res=%+v err=%v", res, err)
	}
	if store.saves != 1 {
		t.Errorf("saves = %d, want 1", store.saves)
	}
}

func TestReloadRestoresBoards(t *testing.T) {
	store := &memStore{}
	s := newService(t, store, 4)
	for i, p := range []string{"ace", "bob", "cat"} {
		if _, err := s.Submit("arcade", sub(p, int64(100*(i+1)))); err != nil {
			t.Fatal(err)
		}
	}
	reloaded := newService(t, store, 4)
	r, err := reloaded.Standing("arcade", "BOB")
	if err != nil || r.Rank != 2 {
		t.Fatalf("standing=%+v err=%v", r, err)
	}
}

func TestSaveFailureRollsBack(t *testing.T) {
	store := &memStore{}
	s := newService(t, store, 4)
	if _, err := s.Submit("arcade", sub("ace", 100)); err != nil {
		t.Fatal(err)
	}
	store.failErr = errors.New("disk full")

	if _, err := s.Submit("arcade", sub("ace", 900)); err == nil {
		t.Fatal("expected save error")
	}
	if r, _ := s.Standing("arcade", "ace"); r.Score != 100 {
		t.Errorf("score = %d, want rollback to 100", r.Score)
	}
	if _, err := s.Submit("new-board", sub("ace", 100)); err == nil {
		t.Fatal("expected save error")
	}
	if _, err := s.Top("new-board", 0, 10); !errors.Is(err, ErrUnknownBoard) {
		t.Errorf("board created despite failed save: %v", err)
	}
}

func TestBoardLimitAndNames(t *testing.T) {
	s := newService(t, &memStore{}, 1)
	if _, err := s.Submit("../etc", sub("ace", 1)); !errors.Is(err, ErrInvalidBoardName) {
		t.Errorf("err = %v", err)
	}
	if _, err := s.Submit("one", sub("ace", 1)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Submit("two", sub("ace", 1)); !errors.Is(err, ErrBoardLimit) {
		t.Errorf("err = %v", err)
	}
	// An invalid submission to a new board reports the validation problem,
	// not the board limit, and creates nothing.
	var ve *leaderboard.ValidationError
	if _, err := s.Submit("two", sub("?", 1)); !errors.As(err, &ve) {
		t.Errorf("err = %v", err)
	}
}

func TestLookups(t *testing.T) {
	s := newService(t, &memStore{}, 4)
	if _, err := s.Top("missing", 0, 10); !errors.Is(err, ErrUnknownBoard) {
		t.Errorf("err = %v", err)
	}
	if _, err := s.Submit("arcade", sub("ace", 1)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Standing("arcade", "nobody"); !errors.Is(err, ErrUnknownPlayer) {
		t.Errorf("err = %v", err)
	}
	if _, err := s.Standing("Bad Name", "ace"); !errors.Is(err, ErrInvalidBoardName) {
		t.Errorf("err = %v", err)
	}
}

func TestNewRejectsBadConfigAndData(t *testing.T) {
	if _, err := New(Config{Rules: leaderboard.DefaultRules(), MaxBoards: 0}, &memStore{}, fakeClock()); err == nil {
		t.Error("expected max boards error")
	}
	bad := &memStore{data: map[string]leaderboard.Snapshot{"Not Valid": {}}}
	if _, err := New(Config{Rules: leaderboard.DefaultRules(), MaxBoards: 4}, bad, fakeClock()); err == nil {
		t.Error("expected board name error")
	}
}

// TestConcurrentSubmits hammers one board from many goroutines; run with
// -race to check the locking. Each player's final score must be their best.
func TestConcurrentSubmits(t *testing.T) {
	store := &memStore{}
	s := newService(t, store, 4)
	const workers, perWorker = 8, 50
	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func(w int) {
			defer wg.Done()
			for i := 0; i < perWorker; i++ {
				if _, err := s.Submit("arcade", sub(fmt.Sprintf("worker%d", w), int64(i*10))); err != nil {
					t.Error(err)
					return
				}
				if _, err := s.Top("arcade", 0, 5); err != nil {
					t.Error(err)
					return
				}
			}
		}(w)
	}
	wg.Wait()
	page, _ := s.Top("arcade", 0, 100)
	if page.Total != workers {
		t.Fatalf("total = %d", page.Total)
	}
	for _, e := range page.Entries {
		if e.Score != (perWorker-1)*10 {
			t.Errorf("%s score = %d", e.Player, e.Score)
		}
	}
}
