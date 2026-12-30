//! Minimal 2D vector math. The core keeps its own type so it has no
//! dependency on the rendering crate's math library.

use std::ops::{Add, AddAssign, Mul, Neg, Sub};

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Vec2 {
    pub x: f32,
    pub y: f32,
}

impl Vec2 {
    pub const ZERO: Vec2 = Vec2 { x: 0.0, y: 0.0 };

    pub const fn new(x: f32, y: f32) -> Vec2 {
        Vec2 { x, y }
    }

    /// Unit vector pointing at `angle` radians, counter-clockwise from +x.
    pub fn from_angle(angle: f32) -> Vec2 {
        let (s, c) = angle.sin_cos();
        Vec2::new(c, s)
    }

    pub fn dot(self, o: Vec2) -> f32 {
        self.x * o.x + self.y * o.y
    }

    /// The z component of the 3D cross product. For a lever arm `r` and a
    /// force `f`, `r.cross(f)` is the counter-clockwise torque.
    pub fn cross(self, o: Vec2) -> f32 {
        self.x * o.y - self.y * o.x
    }

    /// `self` rotated by the angle whose sine and cosine are given.
    pub fn rotated(self, sin: f32, cos: f32) -> Vec2 {
        Vec2::new(self.x * cos - self.y * sin, self.x * sin + self.y * cos)
    }

    /// Perpendicular, rotated 90° counter-clockwise.
    pub fn perp(self) -> Vec2 {
        Vec2::new(-self.y, self.x)
    }

    pub fn length(self) -> f32 {
        self.dot(self).sqrt()
    }

    pub fn is_finite(self) -> bool {
        self.x.is_finite() && self.y.is_finite()
    }
}

impl Add for Vec2 {
    type Output = Vec2;
    fn add(self, o: Vec2) -> Vec2 {
        Vec2::new(self.x + o.x, self.y + o.y)
    }
}

impl AddAssign for Vec2 {
    fn add_assign(&mut self, o: Vec2) {
        self.x += o.x;
        self.y += o.y;
    }
}

impl Sub for Vec2 {
    type Output = Vec2;
    fn sub(self, o: Vec2) -> Vec2 {
        Vec2::new(self.x - o.x, self.y - o.y)
    }
}

impl Mul<f32> for Vec2 {
    type Output = Vec2;
    fn mul(self, s: f32) -> Vec2 {
        Vec2::new(self.x * s, self.y * s)
    }
}

impl Neg for Vec2 {
    type Output = Vec2;
    fn neg(self) -> Vec2 {
        Vec2::new(-self.x, -self.y)
    }
}

/// Number of equal substeps needed so none is longer than `max_step`.
/// Splitting `dt` evenly (instead of an accumulator with a remainder)
/// keeps the core free of hidden state between calls. The small tolerance
/// stops float noise in `dt / max_step` (8.000001 for a 30 Hz frame at a
/// 240 Hz limit) from adding a ninth, slightly shorter step.
pub fn substeps(dt: f32, max_step: f32) -> usize {
    if dt <= 0.0 {
        0
    } else {
        ((dt / max_step - 1e-4).ceil() as usize).max(1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cross_is_counter_clockwise_torque() {
        // A rightward lever pushed up turns counter-clockwise.
        assert!(Vec2::new(1.0, 0.0).cross(Vec2::new(0.0, 1.0)) > 0.0);
    }

    #[test]
    fn rotation_by_quarter_turn() {
        let (s, c) = std::f32::consts::FRAC_PI_2.sin_cos();
        let r = Vec2::new(1.0, 0.0).rotated(s, c);
        assert!((r.x).abs() < 1e-6 && (r.y - 1.0).abs() < 1e-6);
        assert_eq!(Vec2::new(1.0, 0.0).perp(), Vec2::new(0.0, 1.0));
    }

    #[test]
    fn substeps_cover_dt_without_exceeding_max() {
        assert_eq!(substeps(0.0, 0.01), 0);
        assert_eq!(substeps(-1.0, 0.01), 0);
        assert_eq!(substeps(0.005, 0.01), 1);
        assert_eq!(substeps(0.0101, 0.01), 2);
        assert_eq!(substeps(1.0 / 30.0, 1.0 / 240.0), 8);
    }
}
