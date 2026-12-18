//! Walker tuning, validated once so the simulation never re-checks it.

use std::fmt;

use super::math::Vec2;
use super::two_bone::{ChainError, TwoBoneChain};

/// One leg. Offsets are authored for a walker facing +x and mirrored when
/// it turns around.
#[derive(Debug, Clone, PartialEq)]
pub struct LegSpec {
    /// Hip position relative to the pelvis.
    pub hip: Vec2,
    pub upper: f32,
    pub lower: f32,
    /// Neutral foot position, horizontally, relative to the hip.
    pub rest_x: f32,
    /// Whether the knee points the way the walker faces (a human knee) or
    /// backward (a bird's or a spider's rear legs).
    pub knee_forward: bool,
    /// Legs that may not be in the air at the same time as this one. This
    /// is what makes a gait: a biped's two legs exclude each other, a
    /// quadruped's legs exclude their neighbours.
    pub exclusive_with: Vec<usize>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct WalkerConfig {
    pub legs: Vec<LegSpec>,
    /// Desired pelvis height above the ground under the hips.
    pub ride_height: f32,
    pub max_speed: f32,
    /// Horizontal acceleration toward the commanded speed, units/s².
    pub acceleration: f32,
    /// How far a planted foot may drift from its neutral spot before the
    /// leg takes a step.
    pub step_threshold: f32,
    /// Swing time of one step, seconds.
    pub step_duration: f32,
    /// Peak lift of a swinging foot above the straight line between its
    /// take-off and landing spots.
    pub step_height: f32,
    /// Fraction of `step_threshold` the landing spot is placed ahead of
    /// neutral, so the stance phase is centred under the hip. Below 1 so
    /// a foot never lands already past its threshold.
    pub stride_ratio: f32,
    /// Pelvis height smoothing rate, 1/s.
    pub pelvis_rate: f32,
    /// Fraction of each leg's maximum reach the pelvis may use when it
    /// drops to keep planted feet reachable. Keeps knees slightly bent.
    pub reach_margin: f32,
    /// Soft-IK zone as a fraction of each leg's maximum reach.
    pub softness: f32,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ConfigError {
    NoLegs,
    Leg {
        index: usize,
        error: ChainError,
    },
    BadExclusion {
        leg: usize,
        other: usize,
    },
    AsymmetricExclusion {
        leg: usize,
        other: usize,
    },
    /// A planted foot at the step threshold couldn't be reached from the
    /// hip at ride height on flat ground.
    UnreachableStance {
        leg: usize,
    },
    OutOfRange {
        field: &'static str,
        value: f32,
    },
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ConfigError::NoLegs => write!(f, "a walker needs at least one leg"),
            ConfigError::Leg { index, error } => write!(f, "leg {index}: {error}"),
            ConfigError::BadExclusion { leg, other } => {
                write!(
                    f,
                    "leg {leg} excludes leg {other}, which does not exist or is itself"
                )
            }
            ConfigError::AsymmetricExclusion { leg, other } => {
                write!(
                    f,
                    "leg {leg} excludes leg {other} but not the other way round"
                )
            }
            ConfigError::UnreachableStance { leg } => write!(
                f,
                "leg {leg} cannot reach its stance range at ride height; \
                 lower ride_height, step_threshold or rest_x"
            ),
            ConfigError::OutOfRange { field, value } => {
                write!(f, "{field} = {value} is out of range")
            }
        }
    }
}

impl std::error::Error for ConfigError {}

impl LegSpec {
    pub fn chain(&self) -> Result<TwoBoneChain, ChainError> {
        TwoBoneChain::new(self.upper, self.lower)
    }
}

impl WalkerConfig {
    /// A two-legged walker with human-style knees.
    pub fn biped() -> WalkerConfig {
        let leg = |rest_x: f32, other: usize| LegSpec {
            hip: Vec2::new(0.0, 0.0),
            upper: 62.0,
            lower: 58.0,
            rest_x,
            knee_forward: true,
            exclusive_with: vec![other],
        };
        WalkerConfig {
            legs: vec![leg(-5.0, 1), leg(5.0, 0)],
            ride_height: 102.0,
            max_speed: 170.0,
            acceleration: 420.0,
            step_threshold: 34.0,
            step_duration: 0.26,
            step_height: 18.0,
            stride_ratio: 0.85,
            pelvis_rate: 10.0,
            reach_margin: 0.97,
            softness: 0.04,
        }
    }

    /// A four-legged critter: rear knees point back, front knees forward,
    /// and each hip's pair of legs takes turns.
    pub fn quadruped() -> WalkerConfig {
        let leg = |hip_x: f32, rest_x: f32, knee_forward: bool, other: usize| LegSpec {
            hip: Vec2::new(hip_x, 0.0),
            upper: 44.0,
            lower: 46.0,
            rest_x,
            knee_forward,
            exclusive_with: vec![other],
        };
        WalkerConfig {
            legs: vec![
                leg(-38.0, -22.0, false, 1),
                leg(-38.0, 8.0, false, 0),
                leg(38.0, -8.0, true, 3),
                leg(38.0, 22.0, true, 2),
            ],
            ride_height: 64.0,
            max_speed: 150.0,
            acceleration: 380.0,
            step_threshold: 26.0,
            step_duration: 0.2,
            step_height: 14.0,
            stride_ratio: 0.85,
            pelvis_rate: 12.0,
            reach_margin: 0.97,
            softness: 0.04,
        }
    }

    pub fn validate(&self) -> Result<(), ConfigError> {
        if self.legs.is_empty() {
            return Err(ConfigError::NoLegs);
        }
        let positive = |field: &'static str, value: f32| {
            if value.is_finite() && value > 0.0 {
                Ok(())
            } else {
                Err(ConfigError::OutOfRange { field, value })
            }
        };
        let fraction = |field: &'static str, value: f32| {
            if value.is_finite() && value > 0.0 && value <= 1.0 {
                Ok(())
            } else {
                Err(ConfigError::OutOfRange { field, value })
            }
        };
        positive("ride_height", self.ride_height)?;
        positive("acceleration", self.acceleration)?;
        positive("step_threshold", self.step_threshold)?;
        positive("step_duration", self.step_duration)?;
        positive("pelvis_rate", self.pelvis_rate)?;
        fraction("stride_ratio", self.stride_ratio)?;
        fraction("reach_margin", self.reach_margin)?;
        if !(self.max_speed.is_finite() && self.max_speed >= 0.0) {
            return Err(ConfigError::OutOfRange {
                field: "max_speed",
                value: self.max_speed,
            });
        }
        if !(self.step_height.is_finite() && self.step_height >= 0.0) {
            return Err(ConfigError::OutOfRange {
                field: "step_height",
                value: self.step_height,
            });
        }
        if !(self.softness.is_finite() && (0.0..0.5).contains(&self.softness)) {
            return Err(ConfigError::OutOfRange {
                field: "softness",
                value: self.softness,
            });
        }

        for (index, leg) in self.legs.iter().enumerate() {
            let chain = leg
                .chain()
                .map_err(|error| ConfigError::Leg { index, error })?;
            chain
                .with_softness(self.softness * chain.max_reach())
                .map_err(|error| ConfigError::Leg { index, error })?;
            if !leg.hip.is_finite() || !leg.rest_x.is_finite() {
                return Err(ConfigError::OutOfRange {
                    field: "hip/rest_x",
                    value: f32::NAN,
                });
            }
            for &other in &leg.exclusive_with {
                if other >= self.legs.len() || other == index {
                    return Err(ConfigError::BadExclusion { leg: index, other });
                }
                if !self.legs[other].exclusive_with.contains(&index) {
                    return Err(ConfigError::AsymmetricExclusion { leg: index, other });
                }
            }
            // On flat ground with the hip at ride height, a foot drifted to
            // the threshold must still be within the usable reach.
            let usable = chain.max_reach() * self.reach_margin;
            let dx = leg.rest_x.abs() + self.step_threshold;
            if self.ride_height >= usable
                || dx >= (usable * usable - self.ride_height.powi(2)).sqrt()
            {
                return Err(ConfigError::UnreachableStance { leg: index });
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn presets_are_valid() {
        WalkerConfig::biped().validate().unwrap();
        WalkerConfig::quadruped().validate().unwrap();
    }

    #[test]
    fn rejects_broken_gaits_and_geometry() {
        let mut c = WalkerConfig::biped();
        c.legs[0].exclusive_with = vec![0];
        assert_eq!(
            c.validate(),
            Err(ConfigError::BadExclusion { leg: 0, other: 0 })
        );

        let mut c = WalkerConfig::biped();
        c.legs[1].exclusive_with.clear();
        assert_eq!(
            c.validate(),
            Err(ConfigError::AsymmetricExclusion { leg: 0, other: 1 })
        );

        let mut c = WalkerConfig::biped();
        c.ride_height = 119.0;
        assert_eq!(c.validate(), Err(ConfigError::UnreachableStance { leg: 0 }));

        let mut c = WalkerConfig::biped();
        c.step_duration = 0.0;
        assert!(matches!(
            c.validate(),
            Err(ConfigError::OutOfRange {
                field: "step_duration",
                ..
            })
        ));

        let mut c = WalkerConfig::biped();
        c.legs.clear();
        assert_eq!(c.validate(), Err(ConfigError::NoLegs));
    }
}
