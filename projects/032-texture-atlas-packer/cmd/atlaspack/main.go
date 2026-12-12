// Command atlaspack packs a folder of PNG sprites into texture atlas pages
// plus a JSON manifest.
//
//	atlaspack gen     -out sprites -count 120 -seed 7      # make demo sprites
//	atlaspack pack    -in sprites -out out                  # build the atlas
//	atlaspack compare -in sprites                           # heuristic table
//	atlaspack verify  -in sprites -atlas out/atlas.json     # round-trip check
package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"math/rand/v2"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"text/tabwriter"

	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/atlas"
	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/maxrects"
	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/core/pipeline"
	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/internal/fsio"
	"github.com/abubakaromar18/gaming_development/projects/032-texture-atlas-packer/internal/spritegen"
)

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

const usage = `usage: atlaspack <command> [flags]

commands:
  gen      generate procedural demo sprites
  pack     pack a folder of PNGs into atlas pages + JSON
  compare  show occupancy for every heuristic and sort order
  verify   check an atlas reproduces its source sprites exactly

run "atlaspack <command> -h" for flags`

// run is main without the process exit, so tests can drive the CLI.
func run(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, usage)
		return 2
	}
	cmds := map[string]func([]string, io.Writer, io.Writer) error{
		"gen": cmdGen, "pack": cmdPack, "compare": cmdCompare, "verify": cmdVerify,
	}
	cmd, ok := cmds[args[0]]
	if !ok {
		fmt.Fprintf(stderr, "unknown command %q\n\n%s\n", args[0], usage)
		return 2
	}
	if err := cmd(args[1:], stdout, stderr); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		fmt.Fprintln(stderr, "atlaspack:", err)
		var ue usageError
		if errors.As(err, &ue) {
			return 2
		}
		return 1
	}
	return 0
}

// usageError marks bad flags, which exit with status 2 like the flag package.
type usageError struct{ error }

func newFlagSet(name string, stderr io.Writer) *flag.FlagSet {
	fs := flag.NewFlagSet(name, flag.ContinueOnError)
	fs.SetOutput(stderr)
	return fs
}

func parse(fs *flag.FlagSet, args []string) error {
	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return err
		}
		return usageError{err}
	}
	if fs.NArg() > 0 {
		return usageError{fmt.Errorf("unexpected arguments: %s", strings.Join(fs.Args(), " "))}
	}
	return nil
}

func cmdGen(args []string, stdout, stderr io.Writer) error {
	fs := newFlagSet("gen", stderr)
	out := fs.String("out", "sprites", "output folder")
	seed := fs.Uint64("seed", 7, "random seed (same seed, same sprites)")
	cfg := spritegen.Config{}
	fs.IntVar(&cfg.Count, "count", 120, "number of sprites")
	fs.IntVar(&cfg.MinSize, "min", 6, "smallest shape size in pixels")
	fs.IntVar(&cfg.MaxSize, "max", 64, "largest shape size in pixels")
	fs.IntVar(&cfg.MaxMargin, "margin", 6, "largest transparent margin per side")
	if err := parse(fs, args); err != nil {
		return err
	}
	sprites, err := spritegen.Generate(rand.New(rand.NewPCG(*seed, *seed^0x9e3779b97f4a7c15)), cfg)
	if err != nil {
		return usageError{err}
	}
	for _, s := range sprites {
		if err := fsio.WritePNG(filepath.Join(*out, s.Name+".png"), s.Image); err != nil {
			return err
		}
	}
	fmt.Fprintf(stdout, "wrote %d sprites to %s\n", len(sprites), *out)
	return nil
}

// layoutFlags registers the packing flags shared by pack and compare.
type layoutFlags struct {
	opt                  atlas.Options
	heuristic, sortOrder string
	noRotate, noTight    bool
}

func addLayoutFlags(fs *flag.FlagSet, withStrategy bool) *layoutFlags {
	lf := &layoutFlags{opt: atlas.DefaultOptions(), heuristic: "auto", sortOrder: "auto"}
	fs.IntVar(&lf.opt.MaxWidth, "width", lf.opt.MaxWidth, "max page width")
	fs.IntVar(&lf.opt.MaxHeight, "height", lf.opt.MaxHeight, "max page height")
	fs.IntVar(&lf.opt.Padding, "padding", lf.opt.Padding, "pixels between sprites")
	fs.IntVar(&lf.opt.Border, "border", lf.opt.Border, "pixels between sprites and page edges")
	fs.IntVar(&lf.opt.Extrude, "extrude", lf.opt.Extrude, "repeat edge pixels outward N times")
	fs.BoolVar(&lf.opt.PowerOfTwo, "pot", false, "round page sizes up to powers of two")
	fs.BoolVar(&lf.noRotate, "no-rotate", false, "never rotate sprites")
	fs.BoolVar(&lf.noTight, "no-tight", false, "only crop the last page instead of searching for its smallest size")
	if withStrategy {
		fs.StringVar(&lf.heuristic, "heuristic", "auto", "auto, "+names(maxrects.Heuristics()))
		fs.StringVar(&lf.sortOrder, "sort", "auto", "auto, "+names(atlas.SortOrders()))
	}
	return lf
}

// resolve applies the string flags. auto is all-or-nothing: tuning one knob
// while searching the other would make results hard to reason about.
func (lf *layoutFlags) resolve() (opt atlas.Options, auto bool, err error) {
	opt = lf.opt
	opt.AllowRotate, opt.Tight = !lf.noRotate, !lf.noTight
	hAuto, sAuto := lf.heuristic == "auto", lf.sortOrder == "auto"
	if hAuto != sAuto {
		return opt, false, usageError{errors.New("-heuristic and -sort must both be auto or both be set")}
	}
	if hAuto {
		return opt, true, nil
	}
	if opt.Heuristic, err = maxrects.ParseHeuristic(lf.heuristic); err != nil {
		return opt, false, usageError{err}
	}
	if opt.Sort, err = atlas.ParseSortOrder(lf.sortOrder); err != nil {
		return opt, false, usageError{err}
	}
	return opt, false, nil
}

func cmdPack(args []string, stdout, stderr io.Writer) error {
	fs := newFlagSet("pack", stderr)
	in := fs.String("in", "sprites", "folder of PNG sprites")
	out := fs.String("out", "out", "output folder")
	name := fs.String("name", "atlas", "base name for atlas files")
	noTrim := fs.Bool("no-trim", false, "keep transparent margins")
	threshold := fs.Uint("alpha", 0, "trim pixels with alpha <= this (0-255)")
	lf := addLayoutFlags(fs, true)
	if err := parse(fs, args); err != nil {
		return err
	}
	if *threshold > 255 {
		return usageError{fmt.Errorf("-alpha must be 0-255, got %d", *threshold)}
	}
	if *name == "" || strings.ContainsAny(*name, `/\`) {
		return usageError{fmt.Errorf("-name must be a plain file name, got %q", *name)}
	}
	opt, auto, err := lf.resolve()
	if err != nil {
		return err
	}

	sources, err := fsio.LoadSprites(*in)
	if err != nil {
		return err
	}
	res, err := pipeline.Build(sources, pipeline.Config{
		Layout: opt, Auto: auto, Trim: !*noTrim, AlphaThreshold: uint8(*threshold),
		PageName: *name + "-%d.png",
	})
	if err != nil {
		return err
	}
	if err := fsio.WriteAtlas(*out, *name+".json", res); err != nil {
		return err
	}
	fmt.Fprintf(stdout, "packed %d sprites into %d page(s) with %s/%s, occupancy %.1f%%\n",
		len(sources), res.Stats.Pages, res.Options.Heuristic, res.Options.Sort, 100*res.Stats.Occupancy)
	for _, p := range res.Manifest.Pages {
		fmt.Fprintf(stdout, "  %s  %d×%d\n", filepath.Join(*out, p.Image), p.Size.W, p.Size.H)
	}
	fmt.Fprintf(stdout, "  %s\n", filepath.Join(*out, *name+".json"))
	return nil
}

func cmdCompare(args []string, stdout, stderr io.Writer) error {
	fs := newFlagSet("compare", stderr)
	in := fs.String("in", "sprites", "folder of PNG sprites")
	noTrim := fs.Bool("no-trim", false, "keep transparent margins")
	lf := addLayoutFlags(fs, false)
	if err := parse(fs, args); err != nil {
		return err
	}
	opt, _, err := lf.resolve()
	if err != nil {
		return err
	}
	sources, err := fsio.LoadSprites(*in)
	if err != nil {
		return err
	}
	// Same measuring step as pack, so the table matches what pack would build.
	sprites, _, err := pipeline.Measure(sources, !*noTrim, 0)
	if err != nil {
		return err
	}
	trials, err := atlas.Compare(sprites, opt)
	if err != nil {
		return err
	}
	sort.SliceStable(trials, func(i, j int) bool { return atlas.Better(trials[i].Stats, trials[j].Stats) })

	tw := tabwriter.NewWriter(stdout, 0, 0, 2, ' ', tabwriter.AlignRight)
	fmt.Fprintln(tw, "heuristic\tsort\tpages\tpixels\toccupancy\t")
	for _, t := range trials {
		fmt.Fprintf(tw, "%s\t%s\t%d\t%d\t%.1f%%\t\n", t.Options.Heuristic, t.Options.Sort, t.Stats.Pages, t.Stats.PageArea, 100*t.Stats.Occupancy)
	}
	return tw.Flush()
}

func cmdVerify(args []string, stdout, stderr io.Writer) error {
	fs := newFlagSet("verify", stderr)
	in := fs.String("in", "sprites", "folder of PNG sprites")
	atlasPath := fs.String("atlas", "out/atlas.json", "atlas manifest to check")
	if err := parse(fs, args); err != nil {
		return err
	}
	sources, err := fsio.LoadSprites(*in)
	if err != nil {
		return err
	}
	m, pages, err := fsio.ReadAtlas(*atlasPath)
	if err != nil {
		return err
	}
	if err := pipeline.Verify(sources, m, pages); err != nil {
		return err
	}
	fmt.Fprintf(stdout, "ok: %d sprites match %s\n", len(sources), *atlasPath)
	return nil
}

func names[T fmt.Stringer](xs []T) string {
	s := make([]string, len(xs))
	for i, x := range xs {
		s[i] = x.String()
	}
	return strings.Join(s, ", ")
}
