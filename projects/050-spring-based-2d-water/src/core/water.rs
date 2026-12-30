//! The spring-mesh water surface.
//!
//! The surface is a row of columns. Each column `i` has a height offset
//! `xᵢ` from rest and a vertical velocity `vᵢ`, and feels three forces
//! (per unit mass):
//!
//! ```text
//!   aᵢ = −k·xᵢ                      its own spring back to rest height
//!        + s·(xᵢ₋₁ + xᵢ₊₁ − 2xᵢ)     springs to both neighbours
//!        − d·vᵢ                      damping
//! ```
//!
//! The neighbour term is the discrete Laplacian, so with `k = 0` this is
//! exactly the finite-difference wave equation `ẍ = c²·∂²x/∂x²` with wave
//! speed `c = spacing·√s`. The `k` term makes it a Klein–Gordon equation:
//! a little dispersion that lets local disturbances settle instead of
//! sloshing forever. Ends are reflective (each end column is its own
//! missing neighbour), which is what pool walls do to a ripple.
//!
//! Integration is semi-implicit (symplectic) Euler: update velocity from
//! the forces, then position from the new velocity. It is as cheap as plain
//! Euler but doesn't gain energy, so the undamped surface rings forever
//! instead of exploding.

use super::config::{ConfigError, WaterConfig};
use super::math::substeps;

/// Anything a floating body can sample: a height and slope under a point,
/// and how fast the surface there is moving vertically. Bodies only see the
/// water through this trait, so they can be tested against a flat plane.
pub trait Surface {
    fn height_at(&self, x: f32) -> f32;
    fn slope_at(&self, x: f32) -> f32;
    fn velocity_at(&self, x: f32) -> f32;
}

/// Perfectly still water at a fixed height.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FlatSurface(pub f32);

impl Surface for FlatSurface {
    fn height_at(&self, _x: f32) -> f32 {
        self.0
    }
    fn slope_at(&self, _x: f32) -> f32 {
        0.0
    }
    fn velocity_at(&self, _x: f32) -> f32 {
        0.0
    }
}

#[derive(Debug, Clone)]
pub struct WaterSurface {
    cfg: WaterConfig,
    offset: Vec<f32>,
    velocity: Vec<f32>,
    /// Scratch buffer for accelerations, kept to avoid a per-step allocation.
    accel: Vec<f32>,
}

impl WaterSurface {
    pub fn new(cfg: WaterConfig) -> Result<WaterSurface, ConfigError> {
        cfg.validate()?;
        let n = cfg.columns;
        Ok(WaterSurface {
            cfg,
            offset: vec![0.0; n],
            velocity: vec![0.0; n],
            accel: vec![0.0; n],
        })
    }

    pub fn config(&self) -> &WaterConfig {
        &self.cfg
    }

    pub fn columns(&self) -> usize {
        self.offset.len()
    }

    pub fn width(&self) -> f32 {
        self.cfg.width()
    }

    pub fn rest_height(&self) -> f32 {
        self.cfg.depth
    }

    /// World x of column `i`.
    pub fn column_x(&self, i: usize) -> f32 {
        i as f32 * self.cfg.spacing
    }

    /// Surface height of column `i` above the floor.
    pub fn height(&self, i: usize) -> f32 {
        self.cfg.depth + self.offset[i]
    }

    pub fn offsets(&self) -> &[f32] {
        &self.offset
    }

    pub fn velocities(&self) -> &[f32] {
        &self.velocity
    }

    /// Nearest column to `x`, clamped to the pool.
    pub fn nearest_column(&self, x: f32) -> usize {
        let i = (x / self.cfg.spacing).round();
        i.clamp(0.0, (self.columns() - 1) as f32) as usize
    }

    /// Left column index and blend weight for linear interpolation at `x`.
    fn segment(&self, x: f32) -> (usize, f32) {
        let last = (self.columns() - 1) as f32;
        let u = (x / self.cfg.spacing).clamp(0.0, last);
        let i = (u.floor() as usize).min(self.columns() - 2);
        (i, u - i as f32)
    }

    /// Nudges one column's velocity. Coupling and droplets use this.
    pub fn add_velocity(&mut self, column: usize, dv: f32) {
        if let Some(v) = self.velocity.get_mut(column) {
            *v += dv;
        }
    }

    /// Adds `dv` to the columns within `radius` of `x`, tapered with a
    /// raised cosine so the impulse has no sharp edge. A sharp edge would
    /// inject the lattice's highest frequencies, which show up as jagged
    /// sawtooth noise rather than a ripple.
    pub fn impulse(&mut self, x: f32, dv: f32, radius: f32) {
        let radius = radius.max(self.cfg.spacing * 0.5);
        let lo = self.nearest_column(x - radius);
        let hi = self.nearest_column(x + radius);
        for i in lo..=hi {
            let d = (self.column_x(i) - x).abs() / radius;
            if d < 1.0 {
                let w = 0.5 * (1.0 + (std::f32::consts::PI * d).cos());
                self.velocity[i] += dv * w;
            }
        }
    }

    /// Advances the surface by `dt` seconds in equal substeps no longer
    /// than `max_substep`.
    pub fn step(&mut self, dt: f32) {
        let n = substeps(dt, self.cfg.max_substep);
        if n == 0 {
            return;
        }
        let h = dt / n as f32;
        for _ in 0..n {
            self.substep(h);
        }
    }

    fn substep(&mut self, h: f32) {
        let k = self.cfg.stiffness;
        let s = self.cfg.spread;
        let d = self.cfg.damping;
        let last = self.columns() - 1;
        for i in 0..=last {
            let x = self.offset[i];
            // Reflective walls: a missing neighbour mirrors the end column,
            // so no spring force (and no flux) crosses the wall.
            let left = if i == 0 { x } else { self.offset[i - 1] };
            let right = if i == last { x } else { self.offset[i + 1] };
            self.accel[i] = -k * x + s * (left + right - 2.0 * x) - d * self.velocity[i];
        }
        // The surface can't sink through the floor. Clamping is a rare
        // safety net for huge impacts, so the energy it removes is fine.
        let floor = -self.cfg.depth;
        for i in 0..=last {
            self.velocity[i] += self.accel[i] * h;
            self.offset[i] += self.velocity[i] * h;
            if self.offset[i] < floor {
                self.offset[i] = floor;
                self.velocity[i] = self.velocity[i].max(0.0);
            }
        }
    }

    /// Mechanical energy per unit mass: kinetic, column springs, and
    /// neighbour springs. Damping makes it fall; nothing makes it rise.
    pub fn energy(&self) -> f32 {
        let k = self.cfg.stiffness;
        let s = self.cfg.spread;
        let kinetic: f32 = self.velocity.iter().map(|v| v * v).sum();
        let column: f32 = self.offset.iter().map(|x| x * x).sum();
        let neighbour: f32 = self.offset.windows(2).map(|w| (w[1] - w[0]).powi(2)).sum();
        0.5 * (kinetic + k * column + s * neighbour)
    }

    /// Sum of column velocities. The neighbour springs only move momentum
    /// between columns, so with `k = 0` and no damping this never changes.
    pub fn total_velocity(&self) -> f32 {
        self.velocity.iter().sum()
    }

    /// Largest height offset from rest anywhere on the surface.
    pub fn max_amplitude(&self) -> f32 {
        self.offset.iter().fold(0.0, |m, x| m.max(x.abs()))
    }

    /// Flattens the surface and stops all motion.
    pub fn reset(&mut self) {
        self.offset.iter_mut().for_each(|x| *x = 0.0);
        self.velocity.iter_mut().for_each(|v| *v = 0.0);
    }
}

impl Surface for WaterSurface {
    /// Piecewise-linear height, clamped to the end columns outside the pool.
    fn height_at(&self, x: f32) -> f32 {
        let (i, t) = self.segment(x);
        self.cfg.depth + self.offset[i] + (self.offset[i + 1] - self.offset[i]) * t
    }

    /// Slope of the segment under `x` (dy/dx).
    fn slope_at(&self, x: f32) -> f32 {
        let (i, _) = self.segment(x);
        (self.offset[i + 1] - self.offset[i]) / self.cfg.spacing
    }

    fn velocity_at(&self, x: f32) -> f32 {
        let (i, t) = self.segment(x);
        self.velocity[i] + (self.velocity[i + 1] - self.velocity[i]) * t
    }
}
