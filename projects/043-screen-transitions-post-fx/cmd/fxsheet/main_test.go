package main

import (
	"bytes"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRunWritesTheSheet(t *testing.T) {
	out := filepath.Join(t.TempDir(), "nested", "sheet.png")
	var stdout bytes.Buffer
	if err := run([]string{"-out", out, "-w", "40", "-h", "24", "-cols", "3", "-gap", "2"}, &stdout); err != nil {
		t.Fatal(err)
	}
	f, err := os.Open(out)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	img, err := png.Decode(f)
	if err != nil {
		t.Fatal(err)
	}
	// 3 columns × 40 + 4 gaps × 2; 5 rows × 24 + 6 gaps × 2
	if b := img.Bounds(); b.Dx() != 128 || b.Dy() != 132 {
		t.Fatalf("sheet is %v", b)
	}
	if !strings.Contains(stdout.String(), "128x132") {
		t.Fatalf("stdout %q", stdout.String())
	}
}

func TestRunIsReproducible(t *testing.T) {
	dir := t.TempDir()
	read := func(name string) []byte {
		p := filepath.Join(dir, name)
		if err := run([]string{"-out", p, "-w", "32", "-h", "18", "-seed", "9"}, &bytes.Buffer{}); err != nil {
			t.Fatal(err)
		}
		b, _ := os.ReadFile(p)
		return b
	}
	if !bytes.Equal(read("a.png"), read("b.png")) {
		t.Fatal("same flags produced different sheets")
	}
}

func TestRunRejectsBadFlags(t *testing.T) {
	for _, args := range [][]string{{"-cols", "1"}, {"-w", "2"}, {"-gap", "-1"}, {"-max-aberration", "-3"}, {"-nope"}} {
		if err := run(args, &bytes.Buffer{}); err == nil {
			t.Errorf("%v accepted", args)
		}
	}
}
