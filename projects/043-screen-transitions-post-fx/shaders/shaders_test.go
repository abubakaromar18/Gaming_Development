package shaders

import (
	"regexp"
	"strings"
	"testing"

	"github.com/abubakaromar18/gaming_development/projects/043-screen-transitions-post-fx/core/transition"
)

var uniformDecl = regexp.MustCompile(`(?m)^var (\w+) (float|vec2|vec3|vec4)$`)

// declared returns the uniforms a Kage source declares, by name → type.
func declared(src []byte) map[string]string {
	out := map[string]string{}
	for _, m := range uniformDecl.FindAllSubmatch(src, -1) {
		out[string(m[1])] = string(m[2])
	}
	return out
}

// The Go side and the shader side are written in two languages; this test is
// the contract between them. A renamed or retyped uniform fails here instead
// of silently rendering black at runtime.
func TestEveryShaderDeclaresExactlyTheUniformsGoSends(t *testing.T) {
	for _, k := range transition.Kinds() {
		src, err := Transition(k)
		if err != nil {
			t.Fatal(err)
		}
		m, err := transition.NewMask(transition.DefaultSpec(k), 0.5, 320, 180)
		if err != nil {
			t.Fatal(err)
		}
		decl := declared(src)
		sent := m.Uniforms()
		if len(decl) != len(sent) {
			t.Errorf("%s: shader declares %v, Go sends %v", k, decl, sent)
		}
		for name, v := range sent {
			typ, ok := decl[name]
			if !ok {
				t.Errorf("%s: Go sends %s, shader does not declare it", k, name)
				continue
			}
			want := map[string]int{"float": 0, "vec2": 2, "vec3": 3, "vec4": 4}[typ]
			switch x := v.(type) {
			case float32:
				if want != 0 {
					t.Errorf("%s.%s: shader %s, Go float32", k, name, typ)
				}
			case []float32:
				if len(x) != want {
					t.Errorf("%s.%s: shader %s, Go []float32 len %d", k, name, typ, len(x))
				}
			}
		}
		usesNoise := strings.Contains(string(src), "imageSrc2")
		if usesNoise != m.NeedsNoise() {
			t.Errorf("%s: shader noise use %v, Mask.NeedsNoise %v", k, usesNoise, m.NeedsNoise())
		}
	}
}

func TestShaderSourcesAreWellFormed(t *testing.T) {
	sources := [][]byte{Aberration()}
	for _, k := range transition.Kinds() {
		src, _ := Transition(k)
		sources = append(sources, src)
	}
	for i, src := range sources {
		s := string(src)
		if !strings.HasPrefix(s, "//kage:unit pixels\n") {
			t.Errorf("source %d must start with the pixels unit directive", i)
		}
		if !strings.Contains(s, "\npackage main\n") || !strings.Contains(s, "func Fragment(dstPos vec4, srcPos vec2, color vec4) vec4 {") {
			t.Errorf("source %d is missing package main or the Fragment entry point", i)
		}
		if strings.Count(s, "{") != strings.Count(s, "}") {
			t.Errorf("source %d has unbalanced braces", i)
		}
	}
	if d := declared(Aberration()); len(d) != 1 || d["Strength"] != "float" {
		t.Errorf("aberration uniforms %v", d)
	}
}

func TestUnknownKind(t *testing.T) {
	if _, err := Transition(transition.Kind(99)); err == nil {
		t.Fatal("expected error")
	}
}
