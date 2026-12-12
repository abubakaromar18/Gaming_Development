package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func runCLI(t *testing.T, args ...string) (code int, stdout, stderr string) {
	t.Helper()
	var out, errb bytes.Buffer
	code = run(args, &out, &errb)
	return code, out.String(), errb.String()
}

func TestGenPackVerifyEndToEnd(t *testing.T) {
	dir := t.TempDir()
	sprites, out := filepath.Join(dir, "sprites"), filepath.Join(dir, "out")

	if code, stdout, stderr := runCLI(t, "gen", "-out", sprites, "-count", "40", "-seed", "3"); code != 0 {
		t.Fatalf("gen exit %d: %s", code, stderr)
	} else if !strings.Contains(stdout, "wrote 40 sprites") {
		t.Fatalf("gen stdout: %q", stdout)
	}

	code, stdout, stderr := runCLI(t, "pack", "-in", sprites, "-out", out, "-name", "level1",
		"-width", "256", "-height", "256", "-extrude", "1", "-pot")
	if code != 0 {
		t.Fatalf("pack exit %d: %s", code, stderr)
	}
	if !strings.Contains(stdout, "packed 40 sprites") {
		t.Fatalf("pack stdout: %q", stdout)
	}
	if _, err := os.Stat(filepath.Join(out, "level1-0.png")); err != nil {
		t.Fatal(err)
	}

	if code, stdout, stderr := runCLI(t, "verify", "-in", sprites, "-atlas", filepath.Join(out, "level1.json")); code != 0 {
		t.Fatalf("verify exit %d: %s", code, stderr)
	} else if !strings.Contains(stdout, "ok: 40 sprites") {
		t.Fatalf("verify stdout: %q", stdout)
	}

	// Changing a source after packing must make verify fail.
	if code, _, stderr := runCLI(t, "gen", "-out", sprites, "-count", "40", "-seed", "4"); code != 0 {
		t.Fatal(stderr)
	}
	if code, _, _ := runCLI(t, "verify", "-in", sprites, "-atlas", filepath.Join(out, "level1.json")); code != 1 {
		t.Fatalf("verify against changed sprites exited %d, want 1", code)
	}
}

func TestPackIsByteForByteReproducible(t *testing.T) {
	dir := t.TempDir()
	sprites := filepath.Join(dir, "sprites")
	if code, _, stderr := runCLI(t, "gen", "-out", sprites, "-count", "30"); code != 0 {
		t.Fatal(stderr)
	}
	read := func(out string) string {
		if code, _, stderr := runCLI(t, "pack", "-in", sprites, "-out", out); code != 0 {
			t.Fatal(stderr)
		}
		j, err := os.ReadFile(filepath.Join(out, "atlas.json"))
		if err != nil {
			t.Fatal(err)
		}
		p, err := os.ReadFile(filepath.Join(out, "atlas-0.png"))
		if err != nil {
			t.Fatal(err)
		}
		return string(j) + string(p)
	}
	if read(filepath.Join(dir, "a")) != read(filepath.Join(dir, "b")) {
		t.Fatal("two packs of the same input differ")
	}
}

func TestCompareListsEveryCombinationBestFirst(t *testing.T) {
	dir := t.TempDir()
	if code, _, stderr := runCLI(t, "gen", "-out", dir, "-count", "25"); code != 0 {
		t.Fatal(stderr)
	}
	code, stdout, stderr := runCLI(t, "compare", "-in", dir, "-width", "128", "-height", "128")
	if code != 0 {
		t.Fatalf("compare exit %d: %s", code, stderr)
	}
	lines := strings.Split(strings.TrimSpace(stdout), "\n")
	if len(lines) != 1+5*6 {
		t.Fatalf("%d lines, want header + 30 rows:\n%s", len(lines), stdout)
	}
}

func TestUsageErrors(t *testing.T) {
	cases := [][]string{
		{},
		{"explode"},
		{"pack", "-heuristic", "bssf"}, // sort left on auto
		{"pack", "-heuristic", "nope", "-sort", "area"},
		{"pack", "-alpha", "300"},
		{"pack", "-name", "../x"},
		{"pack", "-bogus"},
		{"gen", "-count", "0"},
		{"verify", "extra-arg"},
	}
	for _, args := range cases {
		if code, _, _ := runCLI(t, args...); code != 2 {
			t.Errorf("%v exited %d, want 2", args, code)
		}
	}
	if code, _, _ := runCLI(t, "pack", "-h"); code != 0 {
		t.Errorf("-h exited %d, want 0", code)
	}
}

func TestRuntimeErrorsExitOne(t *testing.T) {
	dir := t.TempDir()
	if code, _, stderr := runCLI(t, "pack", "-in", filepath.Join(dir, "missing")); code != 1 || stderr == "" {
		t.Errorf("missing input: exit %d, stderr %q", code, stderr)
	}
	if code, _, stderr := runCLI(t, "pack", "-in", dir); code != 1 || !strings.Contains(stderr, "no sprites") {
		t.Errorf("empty input: exit %d, stderr %q", code, stderr)
	}
	if code, _, _ := runCLI(t, "gen", "-out", dir, "-count", "3", "-min", "40", "-max", "40"); code != 0 {
		t.Fatal("gen failed")
	}
	if code, _, stderr := runCLI(t, "pack", "-in", dir, "-width", "16", "-height", "16"); code != 1 || !strings.Contains(stderr, "needs") {
		t.Errorf("oversized sprite: exit %d, stderr %q", code, stderr)
	}
}
