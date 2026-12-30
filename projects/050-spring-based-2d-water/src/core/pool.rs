//! The pool: water surface, floating bodies and spray, stepped together.
//!
//! Each substep runs in a fixed order:
//!
//! 1. every body samples the surface and integrates buoyancy, drag and
//!    gravity against it;
//! 2. each body drags the columns under it toward its own vertical motion
//!    (two-way coupling: a falling crate pushes the water down, a bobbing
//!    one makes rings);
//! 3. bodies that just broke the surface fast enough throw spray;
//! 4. the springs integrate;
//! 5. droplets fly, and the ones that fall back in kick the surface.
//!
//! Bodies read the water before it moves and the water reads the bodies
//! after they move, so every coupling uses one consistent snapshot per
//! substep and the result doesn't depend on the order bodies were added.

use super::body::{Body, BodyId, BodySpec, Bounds, SubmergedCell};
use super::config::{ConfigError, PoolConfig};
use super::droplets::{Droplet, Droplets};
use super::math::{substeps, Vec2};
use super::rng::SplitMix64;
use super::water::{Surface, WaterSurface};

/// Submerged fraction below which a body counts as "out of the water" for
/// splash detection.
const DRY_FRACTION: f32 = 0.02;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum SplashSource {
    Body(BodyId),
    Disturbance,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum PoolEvent {
    /// Something hit the surface hard enough to throw spray.
    Splash {
        x: f32,
        speed: f32,
        droplets: usize,
        source: SplashSource,
    },
}

#[derive(Debug, Clone)]
pub struct Pool {
    cfg: PoolConfig,
    water: WaterSurface,
    bodies: Vec<Body>,
    droplets: Droplets,
    rng: SplitMix64,
    next_id: u32,
    time: f64,
    /// Reused per-body buffer for buoyancy cells.
    cells: Vec<SubmergedCell>,
    /// Reused buffer of (column, Δv) coupling kicks for one substep.
    kicks: Vec<(usize, f32)>,
}

impl Pool {
    pub fn new(cfg: PoolConfig, seed: u64) -> Result<Pool, ConfigError> {
        cfg.validate()?;
        let water = WaterSurface::new(cfg.water.clone())?;
        Ok(Pool {
            cfg,
            water,
            bodies: Vec::new(),
            droplets: Droplets::new(),
            rng: SplitMix64::new(seed),
            next_id: 0,
            time: 0.0,
            cells: Vec::new(),
            kicks: Vec::new(),
        })
    }

    pub fn config(&self) -> &PoolConfig {
        &self.cfg
    }

    pub fn water(&self) -> &WaterSurface {
        &self.water
    }

    pub fn bodies(&self) -> &[Body] {
        &self.bodies
    }

    pub fn body(&self, id: BodyId) -> Option<&Body> {
        self.bodies.iter().find(|b| b.id() == id)
    }

    pub fn droplets(&self) -> &[Droplet] {
        self.droplets.items()
    }

    /// Simulated seconds since the pool was created.
    pub fn time(&self) -> f64 {
        self.time
    }

    pub fn bounds(&self) -> Bounds {
        Bounds {
            left: 0.0,
            right: self.water.width(),
            floor: 0.0,
        }
    }

    /// Drops a body into the pool, at rest, centred on `pos`.
    pub fn add_body(
        &mut self,
        spec: BodySpec,
        pos: Vec2,
        angle: f32,
    ) -> Result<BodyId, ConfigError> {
        if self.bodies.len() >= self.cfg.max_bodies {
            return Err(ConfigError::TooManyBodies(self.cfg.max_bodies));
        }
        let id = BodyId(self.next_id);
        let body = Body::new(id, spec, pos, angle)?;
        self.next_id += 1;
        self.bodies.push(body);
        Ok(id)
    }

    pub fn clear_bodies(&mut self) {
        self.bodies.clear();
    }

    /// Hits the surface at `x` with vertical speed `dv` (negative pushes
    /// down) spread over `radius`. A hard enough downward hit throws spray.
    pub fn disturb(&mut self, x: f32, dv: f32, radius: f32) -> Option<PoolEvent> {
        self.water.impulse(x, dv, radius);
        let speed = -dv;
        let y = self.water.height_at(x);
        let droplets =
            self.droplets
                .splash(&mut self.rng, &self.cfg.splash, x, y, radius * 0.5, speed);
        (droplets > 0).then_some(PoolEvent::Splash {
            x,
            speed,
            droplets,
            source: SplashSource::Disturbance,
        })
    }

    /// Releases one raindrop at a random x, `height` above the floor,
    /// falling at a random speed in `[min_speed, max_speed)`.
    pub fn rain(&mut self, height: f32, min_speed: f32, max_speed: f32) -> bool {
        let x = self.rng.range(0.0, self.water.width());
        let speed = self.rng.range(min_speed, max_speed);
        let drop = Droplet {
            pos: Vec2::new(x, height),
            vel: Vec2::new(0.0, -speed),
            radius: self.rng.range(1.0, 2.0),
        };
        self.droplets.push(drop, &self.cfg.splash)
    }

    /// Clears bodies, spray and waves. The RNG keeps its position, so a
    /// reset pool doesn't replay the previous run's spray.
    pub fn reset(&mut self) {
        self.water.reset();
        self.bodies.clear();
        self.droplets.clear();
    }

    /// Advances everything by `dt` seconds and returns what happened.
    pub fn step(&mut self, dt: f32) -> Vec<PoolEvent> {
        let mut events = Vec::new();
        let n = substeps(dt, self.cfg.water.max_substep);
        if n == 0 {
            return events;
        }
        let h = dt / n as f32;
        for _ in 0..n {
            self.substep(h, &mut events);
        }
        self.time += dt as f64;
        events
    }

    fn substep(&mut self, h: f32, events: &mut Vec<PoolEvent>) {
        let fluid = &self.cfg.fluid;
        let bounds = self.bounds();
        // Column velocity changes from coupling, applied after every body
        // has read the same, unmodified surface.
        self.kicks.clear();

        for body in &mut self.bodies {
            let was_dry = body.submerged_fraction() < DRY_FRACTION;
            let falling = -body.vel.y;

            body.sample_submerged(
                &self.water,
                fluid.sample_cols,
                fluid.sample_rows,
                &mut self.cells,
            );
            for cell in &self.cells {
                // Weight by the share of a column this cell covers, so a
                // tall body (many stacked rows) doesn't push harder than a
                // flat one of the same width.
                let weight = cell.wet_area / (self.cfg.water.spacing * body.spec().height);
                let column = self.water.nearest_column(cell.pos.x);
                let water_v = self.water.velocities()[column];
                self.kicks.push((
                    column,
                    fluid.coupling * weight * (cell.point_vy - water_v) * h,
                ));
            }
            body.integrate(h, &self.water, fluid, &bounds, &self.cells);

            if was_dry && body.submerged_fraction() >= DRY_FRACTION {
                let x = body.pos.x;
                let y = self.water.height_at(x);
                let half = body.spec().width * 0.5;
                let droplets =
                    self.droplets
                        .splash(&mut self.rng, &self.cfg.splash, x, y, half, falling);
                if droplets > 0 {
                    events.push(PoolEvent::Splash {
                        x,
                        speed: falling,
                        droplets,
                        source: SplashSource::Body(body.id()),
                    });
                }
            }
        }
        for &(column, dv) in &self.kicks {
            self.water.add_velocity(column, dv);
        }

        self.water.step(h);
        self.droplets
            .step(h, fluid.gravity, &self.cfg.splash, &mut self.water);
    }
}
