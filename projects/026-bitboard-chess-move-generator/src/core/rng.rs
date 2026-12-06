//! Injectable randomness.
//!
//! Magic-number search and Zobrist keys both need random 64-bit numbers.
//! They take a `SplitMix64` by reference instead of reaching for an OS RNG,
//! so the tables are identical on every run and every machine, and tests
//! can rebuild them from other seeds.

/// Sebastiano Vigna's SplitMix64: tiny, fast, and fully determined by its seed.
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
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    /// A number with roughly 8 of 64 bits set. Good magic multipliers are
    /// sparse, so AND-ing three draws makes the search converge much faster.
    pub fn sparse_u64(&mut self) -> u64 {
        self.next_u64() & self.next_u64() & self.next_u64()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_reference_output() {
        let mut r = SplitMix64::new(1234567);
        assert_eq!(r.next_u64(), 6457827717110365317);
        assert_eq!(r.next_u64(), 3203168211198807973);
    }

    #[test]
    fn sparse_numbers_are_sparse_on_average() {
        let mut r = SplitMix64::new(42);
        let total: u32 = (0..1000).map(|_| r.sparse_u64().count_ones()).sum();
        let mean = total as f64 / 1000.0;
        assert!((6.0..10.0).contains(&mean), "mean popcount {mean}");
    }
}
