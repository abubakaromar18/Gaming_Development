// Package service turns the pure leaderboard core into a concurrent,
// persistent service: it owns the boards, serializes access with a lock,
// stamps submissions with the injected clock, and saves after every change.
package service

import (
	"errors"
	"fmt"
	"sort"
	"sync"
	"time"

	"github.com/abubakaromar18/gaming_development/projects/022-local-high-score-service/core/leaderboard"
)

var (
	ErrInvalidBoardName = errors.New("invalid board name")
	ErrUnknownBoard     = errors.New("unknown board")
	ErrBoardLimit       = errors.New("board limit reached")
	ErrUnknownPlayer    = errors.New("player not on board")
)

// Store persists every board at once.
type Store interface {
	Load() (map[string]leaderboard.Snapshot, error)
	Save(map[string]leaderboard.Snapshot) error
}

// Config holds the service's tunables.
type Config struct {
	Rules leaderboard.Rules
	// MaxBoards caps how many boards submissions may create, so a client
	// cannot grow the data file without bound by inventing board names.
	MaxBoards int
}

// Clock returns the current time. Injected so tests control timestamps.
type Clock func() time.Time

// Service is safe for concurrent use.
type Service struct {
	mu     sync.RWMutex
	cfg    Config
	store  Store
	now    Clock
	boards map[string]*leaderboard.Board
}

// New loads existing boards from the store.
func New(cfg Config, store Store, now Clock) (*Service, error) {
	if err := cfg.Rules.Validate(); err != nil {
		return nil, fmt.Errorf("rules: %w", err)
	}
	if cfg.MaxBoards < 1 {
		return nil, fmt.Errorf("max boards must be at least 1, got %d", cfg.MaxBoards)
	}
	snaps, err := store.Load()
	if err != nil {
		return nil, fmt.Errorf("load: %w", err)
	}
	boards := make(map[string]*leaderboard.Board, len(snaps))
	for name, snap := range snaps {
		if !leaderboard.ValidBoardName(name) {
			return nil, fmt.Errorf("load: %w %q", ErrInvalidBoardName, name)
		}
		b, err := leaderboard.Restore(cfg.Rules, snap)
		if err != nil {
			return nil, fmt.Errorf("load board %q: %w", name, err)
		}
		boards[name] = b
	}
	return &Service{cfg: cfg, store: store, now: now, boards: boards}, nil
}

// Submit records a score on a board, creating the board on first use.
// Validation failures are returned as *leaderboard.ValidationError.
//
// Changes are saved before Submit returns. If saving fails, the board is
// rolled back, so memory never claims a score that the file does not hold.
func (s *Service) Submit(board string, sub leaderboard.Submission) (leaderboard.Result, error) {
	if !leaderboard.ValidBoardName(board) {
		return leaderboard.Result{}, ErrInvalidBoardName
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	b, exists := s.boards[board]
	if !exists {
		// Validate before creating, so a bad request can't use up a board slot.
		if _, err := s.cfg.Rules.Check(sub); err != nil {
			return leaderboard.Result{}, err
		}
		if len(s.boards) >= s.cfg.MaxBoards {
			return leaderboard.Result{}, ErrBoardLimit
		}
		var err error
		if b, err = leaderboard.NewBoard(s.cfg.Rules); err != nil {
			return leaderboard.Result{}, err
		}
	}

	before := b.Snapshot()
	res, err := b.Submit(sub, s.now())
	if err != nil || !res.Outcome.Changed() {
		return res, err
	}

	s.boards[board] = b
	if err := s.store.Save(s.snapshotLocked()); err != nil {
		if exists {
			// Restoring a snapshot taken a moment ago cannot fail validation.
			s.boards[board], _ = leaderboard.Restore(s.cfg.Rules, before)
		} else {
			delete(s.boards, board)
		}
		return leaderboard.Result{}, fmt.Errorf("save: %w", err)
	}
	return res, nil
}

// Page is one slice of a board.
type Page struct {
	Total   int
	Entries []leaderboard.Ranked
}

// Top returns entries [offset, offset+limit) of a board.
func (s *Service) Top(board string, offset, limit int) (Page, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	b, err := s.lookupLocked(board)
	if err != nil {
		return Page{}, err
	}
	return Page{Total: b.Len(), Entries: b.Top(offset, limit)}, nil
}

// Standing returns a player's place on a board.
func (s *Service) Standing(board, player string) (leaderboard.Ranked, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	b, err := s.lookupLocked(board)
	if err != nil {
		return leaderboard.Ranked{}, err
	}
	r, ok := b.Standing(player)
	if !ok {
		return leaderboard.Ranked{}, ErrUnknownPlayer
	}
	return r, nil
}

// BoardSummary describes one board for listings.
type BoardSummary struct {
	Name    string `json:"name"`
	Entries int    `json:"entries"`
}

// Boards lists all boards sorted by name.
func (s *Service) Boards() []BoardSummary {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]BoardSummary, 0, len(s.boards))
	for name, b := range s.boards {
		out = append(out, BoardSummary{Name: name, Entries: b.Len()})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

func (s *Service) lookupLocked(board string) (*leaderboard.Board, error) {
	if !leaderboard.ValidBoardName(board) {
		return nil, ErrInvalidBoardName
	}
	b, ok := s.boards[board]
	if !ok {
		return nil, ErrUnknownBoard
	}
	return b, nil
}

func (s *Service) snapshotLocked() map[string]leaderboard.Snapshot {
	out := make(map[string]leaderboard.Snapshot, len(s.boards))
	for name, b := range s.boards {
		out[name] = b.Snapshot()
	}
	return out
}
