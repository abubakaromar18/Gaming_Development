package storage

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/abubakaromar18/gaming_development/projects/022-local-high-score-service/core/leaderboard"
)

func TestMissingFileLoadsEmpty(t *testing.T) {
	boards, err := NewFile(filepath.Join(t.TempDir(), "nope.json")).Load()
	if err != nil || len(boards) != 0 {
		t.Fatalf("boards=%v err=%v", boards, err)
	}
}

func TestSaveLoadRoundTrip(t *testing.T) {
	path := filepath.Join(t.TempDir(), "nested", "scores.json")
	at := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	want := map[string]leaderboard.Snapshot{
		"arcade": {NextSeq: 2, Entries: []leaderboard.Entry{
			{Player: "Zoë", Score: 1200, RunDuration: 95_250 * time.Millisecond, AchievedAt: at, Seq: 2},
		}},
		"empty": {NextSeq: 0, Entries: []leaderboard.Entry{}},
	}
	store := NewFile(path)
	if err := store.Save(want); err != nil {
		t.Fatal(err)
	}
	got, err := store.Load()
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v\nwant %+v", got, want)
	}
	raw, _ := os.ReadFile(path)
	if !strings.Contains(string(raw), `"runMs": 95250`) || !strings.Contains(string(raw), `"version": 1`) {
		t.Errorf("unexpected file contents:\n%s", raw)
	}
}

func TestSaveLeavesNoTempFiles(t *testing.T) {
	dir := t.TempDir()
	store := NewFile(filepath.Join(dir, "scores.json"))
	for i := 0; i < 3; i++ {
		if err := store.Save(map[string]leaderboard.Snapshot{}); err != nil {
			t.Fatal(err)
		}
	}
	files, _ := os.ReadDir(dir)
	if len(files) != 1 {
		t.Fatalf("want only scores.json, got %v", files)
	}
}

func TestLoadRejectsBadFiles(t *testing.T) {
	cases := map[string]string{
		"corrupt":         `{"version": 1, "boards": `,
		"unknown version": `{"version": 99, "boards": {}}`,
	}
	for name, content := range cases {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "scores.json")
			if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
				t.Fatal(err)
			}
			if _, err := NewFile(path).Load(); err == nil {
				t.Fatal("expected an error")
			}
		})
	}
}

func TestSaveFailsWhenDirectoryIsAFile(t *testing.T) {
	blocker := filepath.Join(t.TempDir(), "blocker")
	if err := os.WriteFile(blocker, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := NewFile(filepath.Join(blocker, "scores.json")).Save(map[string]leaderboard.Snapshot{}); err == nil {
		t.Fatal("expected an error")
	}
}
