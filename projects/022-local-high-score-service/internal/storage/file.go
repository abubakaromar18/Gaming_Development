// Package storage persists leaderboard snapshots to a JSON file.
//
// The on-disk format is its own set of types, versioned and decoupled from
// the core's structs, so the core can change shape without breaking saved
// data, and so durations are stored in readable milliseconds.
package storage

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/abubakaromar18/gaming_development/projects/022-local-high-score-service/core/leaderboard"
)

// FormatVersion is the current file format version.
const FormatVersion = 1

type fileFormat struct {
	Version int                    `json:"version"`
	Boards  map[string]boardRecord `json:"boards"`
}

type boardRecord struct {
	NextSeq uint64        `json:"nextSeq"`
	Entries []entryRecord `json:"entries"`
}

type entryRecord struct {
	Player     string    `json:"player"`
	Score      int64     `json:"score"`
	RunMs      int64     `json:"runMs"`
	AchievedAt time.Time `json:"achievedAt"`
	Seq        uint64    `json:"seq"`
}

// File stores all boards in one JSON document.
type File struct {
	path string
}

// NewFile returns a store backed by the file at path. The file and its
// directory are created on the first Save.
func NewFile(path string) *File { return &File{path: path} }

// Load reads all boards. A missing file is an empty store, not an error, so a
// fresh install just works.
func (f *File) Load() (map[string]leaderboard.Snapshot, error) {
	data, err := os.ReadFile(f.path)
	if errors.Is(err, os.ErrNotExist) {
		return map[string]leaderboard.Snapshot{}, nil
	}
	if err != nil {
		return nil, err
	}
	var doc fileFormat
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, fmt.Errorf("decode %s: %w", f.path, err)
	}
	if doc.Version != FormatVersion {
		return nil, fmt.Errorf("%s: unsupported format version %d (want %d)", f.path, doc.Version, FormatVersion)
	}
	out := make(map[string]leaderboard.Snapshot, len(doc.Boards))
	for name, rec := range doc.Boards {
		entries := make([]leaderboard.Entry, len(rec.Entries))
		for i, e := range rec.Entries {
			entries[i] = leaderboard.Entry{
				Player:      e.Player,
				Score:       e.Score,
				RunDuration: time.Duration(e.RunMs) * time.Millisecond,
				AchievedAt:  e.AchievedAt,
				Seq:         e.Seq,
			}
		}
		out[name] = leaderboard.Snapshot{NextSeq: rec.NextSeq, Entries: entries}
	}
	return out, nil
}

// Save atomically replaces the file with the given boards: it writes a
// temporary file in the same directory, syncs it, then renames it over the
// old one. A crash mid-save leaves either the old file or the new one, never
// a half-written mix, which matters for data players care about this much.
func (f *File) Save(boards map[string]leaderboard.Snapshot) error {
	doc := fileFormat{Version: FormatVersion, Boards: make(map[string]boardRecord, len(boards))}
	for name, snap := range boards {
		rec := boardRecord{NextSeq: snap.NextSeq, Entries: make([]entryRecord, len(snap.Entries))}
		for i, e := range snap.Entries {
			rec.Entries[i] = entryRecord{
				Player:     e.Player,
				Score:      e.Score,
				RunMs:      e.RunDuration.Milliseconds(),
				AchievedAt: e.AchievedAt,
				Seq:        e.Seq,
			}
		}
		doc.Boards[name] = rec
	}
	data, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return err
	}

	dir := filepath.Dir(f.path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, filepath.Base(f.path)+".*.tmp")
	if err != nil {
		return err
	}
	// Clean up the temp file on any failure; after a successful rename it no
	// longer exists under this name and Remove is a harmless no-op.
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), f.path)
}
