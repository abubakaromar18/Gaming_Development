package leaderboard

import (
	"fmt"
	"sort"
)

// Snapshot is a board's complete state, for persistence. It deliberately
// excludes the rules: those come from configuration at load time, so an
// operator can change, say, capacity without migrating saved data.
type Snapshot struct {
	NextSeq uint64
	Entries []Entry
}

// Snapshot copies the board's state.
func (b *Board) Snapshot() Snapshot {
	entries := make([]Entry, len(b.entries))
	copy(entries, b.entries)
	return Snapshot{NextSeq: b.nextSeq, Entries: entries}
}

// Restore rebuilds a board from a snapshot under the given rules. Saved data
// is treated as untrusted input: names are re-validated, duplicate players
// and sequence numbers are rejected, entries are re-sorted, and anything past
// the current capacity is dropped.
func Restore(rules Rules, snap Snapshot) (*Board, error) {
	b, err := NewBoard(rules)
	if err != nil {
		return nil, err
	}
	seqs := make(map[uint64]bool, len(snap.Entries))
	entries := make([]Entry, 0, len(snap.Entries))
	for i, e := range snap.Entries {
		if NormalizeName(e.Player) != e.Player {
			return nil, fmt.Errorf("entry %d: player %q is not normalized", i, e.Player)
		}
		if msg := rules.checkName(e.Player); msg != "" {
			return nil, fmt.Errorf("entry %d: player %q %s", i, e.Player, msg)
		}
		key := playerKey(e.Player)
		if _, dup := b.best[key]; dup {
			return nil, fmt.Errorf("entry %d: duplicate player %q", i, e.Player)
		}
		if e.Seq == 0 || e.Seq > snap.NextSeq {
			return nil, fmt.Errorf("entry %d: sequence %d outside 1..%d", i, e.Seq, snap.NextSeq)
		}
		if seqs[e.Seq] {
			return nil, fmt.Errorf("entry %d: duplicate sequence %d", i, e.Seq)
		}
		if e.Score < 0 {
			return nil, fmt.Errorf("entry %d: negative score %d", i, e.Score)
		}
		seqs[e.Seq] = true
		b.best[key] = e
		entries = append(entries, e)
	}
	sort.Slice(entries, func(i, j int) bool { return ranksAbove(entries[i], entries[j]) })
	for _, e := range entries[min(len(entries), rules.Capacity):] {
		delete(b.best, playerKey(e.Player))
	}
	b.entries = entries[:min(len(entries), rules.Capacity)]
	b.nextSeq = snap.NextSeq
	return b, nil
}
