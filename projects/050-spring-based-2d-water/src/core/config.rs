//! Pool tuning, validated once so the simulation never re-checks it.
//!
//! Units: world units (the demo draws them as pixels), seconds, and a
//! density relative to the water's. Spring constants are per unit mass,
//! so `stiffness` and `spread` are in 1/s².

use std::fmt;

/// The surface: a row of vertical springs, one per column.
#[derive(Debug, Clone, PartialEq)]
pub struct WaterConfig {
    /// Number of columns (spring nodes) across the pool.
    pub columns: usize,
    /// Horizontal distance between neighbouring columns.
    pub spacing: f32,
    /// Rest height of the surface above the pool floor.
    pub depth: f32,
    /// Spring pulling each column back to rest height. Low values let waves
    /// travel; high values make the surface snap flat locally.
    pub stiffness: f32,
    /// Spring between neighbouring columns. This is what carries a ripple
    /// sideways: the wave speed is `spacing · √spread`.
    pub spread: f32,
    /// Velocity damping, 1/s. Sets how long ripples ring.
    pub damping: f32,
    /// Longest integration step. `step(dt)` splits `dt` into equal pieces
    /// no longer than this.
    pub max_substep: f32,
}

/// How the water acts on floating bodies, and they on it.
#[derive(Debug, Clone, PartialEq)]
pub struct FluidConfig {
    /// Downward acceleration, units/s².
    pub gravity: f32,
    /// Water density. Bodies lighter than this float.
    pub density: f32,
    /// Linear drag on the submerged part of a body, 1/s.
    pub drag: f32,
    /// Angular drag on the submerged part of a body, 1/s.
    pub angular_drag: f32,
    /// How strongly a moving body drags the columns under it along, 1/s.
    /// This is the body → water half of the two-way coupling.
    pub coupling: f32,
    /// Buoyancy sample grid across a body (columns × rows of cells).
    pub sample_cols: usize,
    pub sample_rows: usize,
    /// Friction coefficient for body contacts with the pool floor and walls.
    pub friction: f32,
    /// Bounciness of those contacts, 0 = dead stop.
    pub restitution: f32,
}

/// Spray: droplets thrown up by impacts.
#[derive(Debug, Clone, PartialEq)]
pub struct SplashConfig {
    /// Slowest downward impact (units/s) that throws droplets.
    pub min_speed: f32,
    /// Droplets per unit of impact speed above `min_speed`.
    pub droplets_per_speed: f32,
    /// Most droplets one splash may throw.
    pub max_per_splash: usize,
    /// Most droplets alive at once; new spray is skipped beyond it.
    pub max_alive: usize,
    /// Droplet launch speed as a fraction of the impact speed.
    pub speed_scale: f32,
    /// Half-angle of the spray cone around straight up, radians.
    pub cone: f32,
    /// Fraction of a droplet's speed handed back to the surface when it
    /// falls in, which makes little secondary ripples.
    pub reentry_transfer: f32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PoolConfig {
    pub water: WaterConfig,
    pub fluid: FluidConfig,
    pub splash: SplashConfig,
    /// Most bodies the pool accepts.
    pub max_bodies: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ConfigError {
    TooFewColumns(usize),
    OutOfRange {
        field: &'static str,
        value: f32,
    },
    /// `max_substep` is too long for the springs: explicit integration of
    /// the stiffest mode would gain energy every step and blow up.
    Unstable {
        max_substep: f32,
        limit: f32,
    },
    TooManyBodies(usize),
}

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ConfigError::TooFewColumns(n) => {
                write!(f, "water needs at least 3 columns, got {n}")
            }
            ConfigError::OutOfRange { field, value } => {
                write!(f, "{field} = {value} is out of range")
            }
            ConfigError::Unstable { max_substep, limit } => write!(
                f,
                "max_substep {max_substep} s is unstable for these springs; \
                 it must be at most {limit} s (lower stiffness/spread or the substep)"
            ),
            ConfigError::TooManyBodies(max) => {
                write!(f, "the pool already holds its limit of {max} bodies")
            }
        }
    }
}

impl std::error::Error for ConfigError {}

fn positive(field: &'static str, value: f32) -> Result<(), ConfigError> {
    if value.is_finite() && value > 0.0 {
        Ok(())
    } else {
        Err(ConfigError::OutOfRange { field, value })
    }
}

fn non_negative(field: &'static str, value: f32) -> Result<(), ConfigError> {
    if value.is_finite() && value >= 0.0 {
        Ok(())
    } else {
        Err(ConfigError::OutOfRange { field, value })
    }
}

fn count(field: &'static str, value: usize) -> Result<(), ConfigError> {
    if value > 0 {
        Ok(())
    } else {
        Err(ConfigError::OutOfRange { field, value: 0.0 })
    }
}

impl WaterConfig {
    /// Highest angular frequency the column lattice can carry: the
    /// alternating up/down mode, where each column's own spring and both
    /// neighbour springs all pull the same way, `ω² = k + 4s`.
    pub fn max_frequency(&self) -> f32 {
        (self.stiffness + 4.0 * self.spread).sqrt()
    }

    /// Longest stable substep. Semi-implicit Euler is stable for `ω·h < 2`;
    /// we require `ω·h ≤ 1` to leave headroom for damping and the extra
    /// stiffness floating bodies add through coupling.
    pub fn stable_substep(&self) -> f32 {
        let w = self.max_frequency();
        if w > 0.0 {
            1.0 / w
        } else {
            f32::INFINITY
        }
    }

    /// Horizontal extent of the surface, first column to last.
    pub fn width(&self) -> f32 {
        (self.columns.saturating_sub(1)) as f32 * self.spacing
    }

    pub fn validate(&self) -> Result<(), ConfigError> {
        if self.columns < 3 {
            return Err(ConfigError::TooFewColumns(self.columns));
        }
        positive("spacing", self.spacing)?;
        positive("depth", self.depth)?;
        non_negative("stiffness", self.stiffness)?;
        non_negative("spread", self.spread)?;
        non_negative("damping", self.damping)?;
        positive("max_substep", self.max_substep)?;
        let limit = self.stable_substep();
        if self.max_substep > limit {
            return Err(ConfigError::Unstable {
                max_substep: self.max_substep,
                limit,
            });
        }
        Ok(())
    }
}

impl FluidConfig {
    pub fn validate(&self) -> Result<(), ConfigError> {
        non_negative("gravity", self.gravity)?;
        positive("density", self.density)?;
        non_negative("drag", self.drag)?;
        non_negative("angular_drag", self.angular_drag)?;
        non_negative("coupling", self.coupling)?;
        count("sample_cols", self.sample_cols)?;
        count("sample_rows", self.sample_rows)?;
        non_negative("friction", self.friction)?;
        if !(self.restitution.is_finite() && (0.0..=1.0).contains(&self.restitution)) {
            return Err(ConfigError::OutOfRange {
                field: "restitution",
                value: self.restitution,
            });
        }
        Ok(())
    }
}

impl SplashConfig {
    pub fn validate(&self) -> Result<(), ConfigError> {
        non_negative("min_speed", self.min_speed)?;
        non_negative("droplets_per_speed", self.droplets_per_speed)?;
        non_negative("speed_scale", self.speed_scale)?;
        non_negative("reentry_transfer", self.reentry_transfer)?;
        if !(self.cone.is_finite() && (0.0..=std::f32::consts::FRAC_PI_2).contains(&self.cone)) {
            return Err(ConfigError::OutOfRange {
                field: "cone",
                value: self.cone,
            });
        }
        Ok(())
    }
}

impl PoolConfig {
    /// A swimming pool: ripples travel far and ring for a few seconds.
    pub fn calm() -> PoolConfig {
        PoolConfig {
            water: WaterConfig {
                columns: 161,
                spacing: 6.0,
                depth: 220.0,
                stiffness: 4.0,
                spread: 2500.0,
                damping: 0.6,
                max_substep: 1.0 / 240.0,
            },
            fluid: FluidConfig {
                gravity: 600.0,
                density: 1.0,
                drag: 2.5,
                angular_drag: 2.5,
                coupling: 4.0,
                sample_cols: 8,
                sample_rows: 4,
                friction: 0.4,
                restitution: 0.1,
            },
            splash: SplashConfig {
                min_speed: 120.0,
                droplets_per_speed: 0.08,
                max_per_splash: 40,
                max_alive: 600,
                speed_scale: 0.55,
                cone: 0.7,
                reentry_transfer: 0.04,
            },
            max_bodies: 24,
        }
    }

    /// Open sea: barely damped, so the surface stays restless.
    pub fn choppy() -> PoolConfig {
        let mut c = PoolConfig::calm();
        c.water.damping = 0.12;
        c.water.stiffness = 1.0;
        c.fluid.drag = 1.5;
        c.fluid.coupling = 6.0;
        c.splash.droplets_per_speed = 0.12;
        c
    }

    /// Syrup: heavy damping and drag, slow waves, little spray.
    pub fn syrup() -> PoolConfig {
        let mut c = PoolConfig::calm();
        c.water.damping = 4.0;
        c.water.spread = 600.0;
        c.fluid.drag = 9.0;
        c.fluid.angular_drag = 9.0;
        c.splash.min_speed = 260.0;
        c.splash.droplets_per_speed = 0.03;
        c
    }

    pub fn validate(&self) -> Result<(), ConfigError> {
        self.water.validate()?;
        self.fluid.validate()?;
        self.splash.validate()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn presets_are_valid() {
        PoolConfig::calm().validate().unwrap();
        PoolConfig::choppy().validate().unwrap();
        PoolConfig::syrup().validate().unwrap();
    }

    #[test]
    fn rejects_an_unstable_substep() {
        let mut c = PoolConfig::calm();
        c.water.max_substep = 1.0 / 30.0;
        assert!(matches!(c.validate(), Err(ConfigError::Unstable { .. })));
    }

    #[test]
    fn rejects_bad_fields() {
        let mut c = PoolConfig::calm();
        c.water.columns = 2;
        assert_eq!(c.validate(), Err(ConfigError::TooFewColumns(2)));

        let mut c = PoolConfig::calm();
        c.fluid.density = 0.0;
        assert!(matches!(
            c.validate(),
            Err(ConfigError::OutOfRange {
                field: "density",
                ..
            })
        ));

        let mut c = PoolConfig::calm();
        c.fluid.sample_rows = 0;
        assert!(matches!(
            c.validate(),
            Err(ConfigError::OutOfRange {
                field: "sample_rows",
                ..
            })
        ));

        let mut c = PoolConfig::calm();
        c.splash.cone = 2.0;
        assert!(matches!(
            c.validate(),
            Err(ConfigError::OutOfRange { field: "cone", .. })
        ));
    }
}
