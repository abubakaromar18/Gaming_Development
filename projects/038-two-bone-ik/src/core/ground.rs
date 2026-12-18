//! What the feet stand on.
//!
//! The walker only ever asks the ground two questions: how high is it at
//! `x`, and which way is up there. Behind this trait can sit the seeded
//! [`Terrain`](super::terrain::Terrain), a flat plane, or (in a real engine)
//! a downward raycast against level collision.

use super::math::Vec2;

pub trait Ground {
    /// Surface height at horizontal position `x` (y-up).
    fn height(&self, x: f32) -> f32;

    /// Surface slope `dy/dx` at `x`.
    fn slope(&self, x: f32) -> f32;

    /// Unit surface normal at `x`, always pointing up-ish (`y > 0`).
    fn normal(&self, x: f32) -> Vec2 {
        Vec2::new(-self.slope(x), 1.0).normalized_or(Vec2::Y)
    }
}

/// An infinite horizontal plane at a fixed height.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FlatGround {
    pub y: f32,
}

impl Ground for FlatGround {
    fn height(&self, _x: f32) -> f32 {
        self.y
    }

    fn slope(&self, _x: f32) -> f32 {
        0.0
    }
}
