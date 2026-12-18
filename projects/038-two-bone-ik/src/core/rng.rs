//! Seeded randomness.
//!
//! The core never touches a global or OS RNG. [`SplitMix64`] is a tiny,
//! reproducible generator for anything that wants a stream of numbers, and
//! [`hash_unit`] is the same mixing function used as a stateless hash, which
//! lets the terrain be infinite: the height at lattice point `i` is a pure
//! function of `(seed, layer, i)`, so nothing has to be stored or generated
//! ahead of the walker.

/// Sebastiano Vigna's SplitMix64.
#[derive(Debug, Clone)]
pub struct SplitMix64 {
    state: u64,
}

impl SplitMix64 {
    pub fn new(seed: u64) -> SplitMix64 {
        SplitMix64 { state: seed }
    }

    pub fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        mix(self.state)
    }

    /// Uniform float in `[0, 1)` built from the top 24 bits, which is all
    /// the precision an `f32` mantissa can hold.
    pub fn next_f32(&mut self) -> f32 {
        (self.next_u64() >> 40) as f32 / (1u64 << 24) as f32
    }

    /// Uniform float in `[lo, hi)`.
    pub fn range(&mut self, lo: f32, hi: f32) -> f32 {
        lo + (hi - lo) * self.next_f32()
    }
}

/// SplitMix64's output finaliser: a bijective avalanche mix of 64 bits.
fn mix(mut z: u64) -> u64 {
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

/// Stateless hash of `(seed, stream, index)` to a float in `[-1, 1]`.
pub fn hash_unit(seed: u64, stream: u64, index: i64) -> f32 {
    let key = seed
        ^ stream.wrapping_mul(0xD1B5_4A32_D192_ED03)
        ^ (index as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    let bits = mix(mix(key)) >> 40;
    bits as f32 / ((1u64 << 24) - 1) as f32 * 2.0 - 1.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_reference_output() {
        // First outputs of the reference C implementation seeded with 1234567.
        let mut r = SplitMix64::new(1234567);
        assert_eq!(r.next_u64(), 6457827717110365317);
        assert_eq!(r.next_u64(), 3203168211198807973);
    }

    #[test]
    fn hash_is_pure_and_bounded() {
        for i in -500..500 {
            let h = hash_unit(7, 2, i);
            assert_eq!(h, hash_unit(7, 2, i));
            assert!((-1.0..=1.0).contains(&h));
        }
        assert_ne!(hash_unit(7, 2, 3), hash_unit(8, 2, 3));
        assert_ne!(hash_unit(7, 2, 3), hash_unit(7, 3, 3));
    }
}
