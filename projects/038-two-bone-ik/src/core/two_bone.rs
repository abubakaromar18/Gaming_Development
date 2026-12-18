//! Analytic two-bone inverse kinematics.
//!
//! A two-bone chain (hip → knee → ankle, shoulder → elbow → wrist) is the one
//! IK problem with a closed-form answer. The root, the joint and the end
//! effector form a triangle whose three sides are all known once the target
//! is chosen: the two bone lengths and the root-to-target distance `d`. The
//! law of cosines then gives both interior angles directly:
//!
//! ```text
//!              joint
//!              /\
//!       upper /  \ lower          cos α = (upper² + d² − lower²) / (2·upper·d)
//!            / β  \               cos β = (upper² + lower² − d²) / (2·upper·lower)
//!      root /α_____\ target
//!                d
//! ```
//!
//! There are two mirror-image solutions (knee in front or behind), chosen by
//! [`Bend`]. No iteration, no convergence threshold, constant cost: that is
//! why every engine ships this as its foot and hand solver, and only reaches
//! for CCD/FABRIK when a chain has three or more bones.

use std::fmt;

use super::math::Vec2;

/// Which of the two mirror solutions to take: the side of the root→target
/// line the joint ends up on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Bend {
    /// Joint lies counter-clockwise from the root→target line.
    CounterClockwise,
    /// Joint lies clockwise from the root→target line.
    Clockwise,
}

impl Bend {
    fn sign(self) -> f32 {
        match self {
            Bend::CounterClockwise => 1.0,
            Bend::Clockwise => -1.0,
        }
    }

    pub fn flipped(self) -> Bend {
        match self {
            Bend::CounterClockwise => Bend::Clockwise,
            Bend::Clockwise => Bend::CounterClockwise,
        }
    }

    /// The bend that puts the joint on the same side as `pole`: the 2D form
    /// of a pole vector ("knee points at this"). When the pole lies on the
    /// root→target line the choice is ambiguous and `fallback` is kept, so
    /// the knee never flips because of a degenerate frame.
    pub fn toward_pole(root: Vec2, target: Vec2, pole: Vec2, fallback: Bend) -> Bend {
        let side = (target - root).cross(pole - root);
        if side > 1e-6 {
            Bend::CounterClockwise
        } else if side < -1e-6 {
            Bend::Clockwise
        } else {
            fallback
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum ChainError {
    /// A bone length was zero, negative, or not finite.
    InvalidLength { upper: f32, lower: f32 },
    /// Softness must be finite, non-negative, and smaller than the span
    /// between the chain's minimum and maximum reach.
    InvalidSoftness { softness: f32, span: f32 },
}

impl fmt::Display for ChainError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ChainError::InvalidLength { upper, lower } => write!(
                f,
                "bone lengths must be finite and positive (upper {upper}, lower {lower})"
            ),
            ChainError::InvalidSoftness { softness, span } => write!(
                f,
                "softness {softness} must be in [0, {span}) for this chain"
            ),
        }
    }
}

impl std::error::Error for ChainError {}

/// Bone lengths plus the soft-reach zone, validated once on construction so
/// [`TwoBoneChain::solve`] never has to check them.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TwoBoneChain {
    upper: f32,
    lower: f32,
    softness: f32,
}

/// The posed chain. Angles are world-space, counter-clockwise from +x.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct IkSolution {
    pub root: Vec2,
    pub joint: Vec2,
    pub end: Vec2,
    pub upper_angle: f32,
    pub lower_angle: f32,
    /// How far the joint is bent away from straight, in `[0, π]`.
    pub joint_bend: f32,
    /// Whether `end` lands on the target (within floating-point noise).
    pub reached: bool,
}

impl IkSolution {
    pub fn error(&self, target: Vec2) -> f32 {
        self.end.distance(target)
    }
}

impl TwoBoneChain {
    pub fn new(upper: f32, lower: f32) -> Result<TwoBoneChain, ChainError> {
        let ok = |l: f32| l.is_finite() && l > 0.0;
        if !ok(upper) || !ok(lower) {
            return Err(ChainError::InvalidLength { upper, lower });
        }
        Ok(TwoBoneChain {
            upper,
            lower,
            softness: 0.0,
        })
    }

    /// Enables soft reach: within `softness` of full extension the solved
    /// distance eases toward the maximum instead of hitting it. See
    /// [`TwoBoneChain::effective_distance`].
    pub fn with_softness(self, softness: f32) -> Result<TwoBoneChain, ChainError> {
        let span = self.max_reach() - self.min_reach();
        if !softness.is_finite() || softness < 0.0 || softness >= span {
            return Err(ChainError::InvalidSoftness { softness, span });
        }
        Ok(TwoBoneChain { softness, ..self })
    }

    pub fn upper(&self) -> f32 {
        self.upper
    }

    pub fn lower(&self) -> f32 {
        self.lower
    }

    pub fn softness(&self) -> f32 {
        self.softness
    }

    /// Fully extended length.
    pub fn max_reach(&self) -> f32 {
        self.upper + self.lower
    }

    /// Closest the end can get to the root when fully folded.
    pub fn min_reach(&self) -> f32 {
        (self.upper - self.lower).abs()
    }

    /// The root-to-end distance the solver will actually pose for a target
    /// `distance` away.
    ///
    /// Hard IK clamps at full reach, and that is the source of the classic
    /// "knee pop": as the target crosses the last few units of reach the knee
    /// angle changes at a rate proportional to `1 / sqrt(max − d)`, which
    /// shoots to infinity, so a leg snaps straight in a single frame. Soft IK
    /// (after Andy Nicholas) replaces the final `softness` units with an
    /// exponential approach:
    ///
    /// ```text
    /// d' = d                                   for d ≤ max − s
    /// d' = (max − s) + s·(1 − e^(−(d − max + s)/s))   otherwise
    /// ```
    ///
    /// which matches value and slope at the seam and never quite reaches
    /// `max`. The leg stays slightly bent and the end lags the target by a
    /// little instead of snapping.
    pub fn effective_distance(&self, distance: f32) -> f32 {
        let max = self.max_reach();
        let s = self.softness;
        let d = if s > 0.0 && distance > max - s {
            let knee = max - s;
            knee + s * (1.0 - (-(distance - knee) / s).exp())
        } else {
            distance.min(max)
        };
        // A zero-length side would make the triangle (and the angle at the
        // root) undefined; keep a hair of distance even for equal bones.
        d.max(self.min_reach()).max(1e-4)
    }

    /// Poses the chain from `root` toward `target`.
    ///
    /// Unreachable targets are handled without special cases: the distance
    /// is clamped into `[min_reach, max_reach]` and the end lands on the
    /// root→target line as close as the chain allows, with `reached = false`.
    /// A target exactly on the root has no direction, so +x is used.
    pub fn solve(&self, root: Vec2, target: Vec2, bend: Bend) -> IkSolution {
        let to_target = target - root;
        let distance = to_target.length();
        let dir = to_target.normalized_or(Vec2::X);
        let d = self.effective_distance(distance);
        let (a, b) = (self.upper, self.lower);

        // Interior angles from the law of cosines. Clamping the cosines
        // absorbs rounding when the triangle is degenerate (straight or
        // fully folded), where acos would otherwise see 1.0000001 → NaN.
        let cos_root = ((a * a + d * d - b * b) / (2.0 * a * d)).clamp(-1.0, 1.0);
        let cos_joint = ((a * a + b * b - d * d) / (2.0 * a * b)).clamp(-1.0, 1.0);
        let alpha = cos_root.acos();
        let beta = cos_joint.acos();

        let s = bend.sign();
        let upper_angle = dir.angle() + s * alpha;
        // The lower bone turns back across the line by the exterior angle.
        let lower_angle = upper_angle - s * (std::f32::consts::PI - beta);

        let joint = root + Vec2::from_angle(upper_angle) * a;
        let end = joint + Vec2::from_angle(lower_angle) * b;

        let tolerance = 1e-4 * self.max_reach().max(1.0);
        IkSolution {
            root,
            joint,
            end,
            upper_angle,
            lower_angle,
            joint_bend: std::f32::consts::PI - beta,
            reached: (d - distance).abs() <= tolerance,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_bad_lengths_and_softness() {
        assert!(TwoBoneChain::new(0.0, 1.0).is_err());
        assert!(TwoBoneChain::new(1.0, f32::NAN).is_err());
        let c = TwoBoneChain::new(3.0, 2.0).unwrap();
        assert!(c.with_softness(-0.1).is_err());
        assert!(c.with_softness(4.0).is_err()); // span is 5 − 1 = 4
        assert!(c.with_softness(1.0).is_ok());
    }

    #[test]
    fn soft_distance_is_continuous_and_bounded() {
        let c = TwoBoneChain::new(50.0, 50.0)
            .unwrap()
            .with_softness(10.0)
            .unwrap();
        let mut prev = c.effective_distance(0.0);
        let mut d = 0.0;
        while d < 200.0 {
            d += 0.01;
            let e = c.effective_distance(d);
            assert!(e <= c.max_reach());
            assert!(e >= prev, "monotonic");
            assert!(e - prev <= 0.0101, "slope never exceeds 1: jump at {d}");
            prev = e;
        }
    }
}
