package transition

import "fmt"

// Kind selects the mask shape of a transition. Each kind has a Kage shader in
// the shaders package and a reference implementation in Mask.At.
type Kind int

const (
	// Fade crossfades every pixel at once.
	Fade Kind = iota
	// Wipe sweeps a soft straight edge across the screen at any angle.
	Wipe
	// Iris opens a circle from a focus point, the classic cartoon "iris out".
	Iris
	// Dissolve reveals pixels in noise order with a glowing burn edge.
	Dissolve
)

var kindNames = [...]string{"fade", "wipe", "iris", "dissolve"}

// Kinds lists every transition kind in declaration order.
func Kinds() []Kind { return []Kind{Fade, Wipe, Iris, Dissolve} }

func (k Kind) String() string {
	if k.valid() {
		return kindNames[k]
	}
	return fmt.Sprintf("Kind(%d)", int(k))
}

func (k Kind) valid() bool { return k >= 0 && int(k) < len(kindNames) }

// ParseKind is the inverse of Kind.String.
func ParseKind(s string) (Kind, error) {
	for i, n := range kindNames {
		if n == s {
			return Kind(i), nil
		}
	}
	return 0, fmt.Errorf("transition: unknown kind %q", s)
}
