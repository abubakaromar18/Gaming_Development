//! Infinite, seeded heightfield terrain.
//!
//! Each [`TerrainLayer`] places a value on every lattice point `i` with
//! [`hash_unit`], so heights are a pure function of `(seed, x)`: the same
//! seed always gives the same hills, nothing is stored, and the walker can
//! go as far as it likes in either direction.

use super::ground::Ground;
use super::rng::hash_unit;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum TerrainLayer {
    /// Smooth hills: random heights every `spacing` units joined by cosine
    /// interpolation, which has zero slope at each lattice point.
    Hills { spacing: f32, amplitude: f32 },
    /// Flat treads `width` units wide, each up to `max_rise` above or below
    /// a common level. Heights jump at tread edges, the worst case for
    /// feet that don't adapt to the ground.
    Steps { width: f32, max_rise: f32 },
}

#[derive(Debug, Clone, PartialEq)]
pub struct Terrain {
    seed: u64,
    base: f32,
    layers: Vec<TerrainLayer>,
}

impl Terrain {
    /// Builds a terrain from layers that are summed together. Layers with
    /// non-positive or non-finite spacing are rejected.
    pub fn new(seed: u64, base: f32, layers: Vec<TerrainLayer>) -> Result<Terrain, String> {
        for layer in &layers {
            let (period, size) = match *layer {
                TerrainLayer::Hills { spacing, amplitude } => (spacing, amplitude),
                TerrainLayer::Steps { width, max_rise } => (width, max_rise),
            };
            if !(period.is_finite() && period > 0.0 && size.is_finite() && size >= 0.0) {
                return Err(format!("invalid terrain layer {layer:?}"));
            }
        }
        if !base.is_finite() {
            return Err(format!("invalid terrain base {base}"));
        }
        Ok(Terrain { seed, base, layers })
    }

    /// Rolling hills with small bumps on top.
    pub fn hills(seed: u64) -> Terrain {
        Terrain::new(
            seed,
            0.0,
            vec![
                TerrainLayer::Hills {
                    spacing: 320.0,
                    amplitude: 70.0,
                },
                TerrainLayer::Hills {
                    spacing: 70.0,
                    amplitude: 9.0,
                },
            ],
        )
        .expect("preset is valid")
    }

    /// A staircase of uneven treads over a gentle roll.
    pub fn stairs(seed: u64) -> Terrain {
        Terrain::new(
            seed,
            0.0,
            vec![
                TerrainLayer::Hills {
                    spacing: 400.0,
                    amplitude: 40.0,
                },
                TerrainLayer::Steps {
                    width: 46.0,
                    max_rise: 16.0,
                },
            ],
        )
        .expect("preset is valid")
    }

    pub fn seed(&self) -> u64 {
        self.seed
    }

    pub fn layers(&self) -> &[TerrainLayer] {
        &self.layers
    }

    /// Height and slope of layer `stream` at `x`.
    fn sample(&self, stream: u64, layer: TerrainLayer, x: f32) -> (f32, f32) {
        match layer {
            TerrainLayer::Hills { spacing, amplitude } => {
                let u = x / spacing;
                let i = u.floor();
                let t = u - i;
                let a = hash_unit(self.seed, stream, i as i64) * amplitude;
                let b = hash_unit(self.seed, stream, i as i64 + 1) * amplitude;
                let pi = std::f32::consts::PI;
                let w = (1.0 - (pi * t).cos()) * 0.5;
                let dw = pi * (pi * t).sin() * 0.5 / spacing;
                (a + (b - a) * w, (b - a) * dw)
            }
            TerrainLayer::Steps { width, max_rise } => {
                let i = (x / width).floor() as i64;
                (hash_unit(self.seed, stream, i) * max_rise, 0.0)
            }
        }
    }
}

impl Ground for Terrain {
    fn height(&self, x: f32) -> f32 {
        self.layers
            .iter()
            .enumerate()
            .map(|(i, &l)| self.sample(i as u64, l, x).0)
            .sum::<f32>()
            + self.base
    }

    fn slope(&self, x: f32) -> f32 {
        self.layers
            .iter()
            .enumerate()
            .map(|(i, &l)| self.sample(i as u64, l, x).1)
            .sum()
    }
}
