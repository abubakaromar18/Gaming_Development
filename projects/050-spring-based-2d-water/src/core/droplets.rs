//! Spray particles.
//!
//! The spring surface is a heightfield: one height per x. It can't
//! represent water leaving the surface, so splashes are faked the way most
//! 2D games do it: impacts throw ballistic droplets, and each droplet hands
//! a little of its speed back to the surface when it falls in, which makes
//! the small secondary ripples that sell the effect.

use super::config::SplashConfig;
use super::math::Vec2;
use super::rng::SplitMix64;
use super::water::{Surface, WaterSurface};

#[derive(Debug, Clone, PartialEq)]
pub struct Droplet {
    pub pos: Vec2,
    pub vel: Vec2,
    pub radius: f32,
}

#[derive(Debug, Clone, Default)]
pub struct Droplets {
    items: Vec<Droplet>,
}

impl Droplets {
    pub fn new() -> Droplets {
        Droplets::default()
    }

    pub fn items(&self) -> &[Droplet] {
        &self.items
    }

    pub fn len(&self) -> usize {
        self.items.len()
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    pub fn clear(&mut self) {
        self.items.clear();
    }

    /// Adds one droplet unless the pool is at its particle budget. Returns
    /// whether it was added.
    pub fn push(&mut self, droplet: Droplet, cfg: &SplashConfig) -> bool {
        if self.items.len() >= cfg.max_alive {
            return false;
        }
        self.items.push(droplet);
        true
    }

    /// Throws spray for an impact of `speed` (units/s, downward) spread over
    /// `[x − half_width, x + half_width]` at height `y`. Droplets on the
    /// left lean left and those on the right lean right, so the spray opens
    /// outward like a crown. Returns how many were thrown.
    pub fn splash(
        &mut self,
        rng: &mut SplitMix64,
        cfg: &SplashConfig,
        x: f32,
        y: f32,
        half_width: f32,
        speed: f32,
    ) -> usize {
        let excess = speed - cfg.min_speed;
        if excess <= 0.0 {
            return 0;
        }
        let wanted = ((excess * cfg.droplets_per_speed) as usize).min(cfg.max_per_splash);
        let mut thrown = 0;
        for _ in 0..wanted {
            let side = rng.range(-1.0, 1.0);
            // Lean outward from the impact centre, plus jitter.
            let tilt = (side * 0.6 + rng.range(-0.4, 0.4)).clamp(-1.0, 1.0) * cfg.cone;
            let dir = Vec2::from_angle(std::f32::consts::FRAC_PI_2 - tilt);
            let launch = speed * cfg.speed_scale * rng.range(0.35, 1.0);
            let droplet = Droplet {
                pos: Vec2::new(x + side * half_width, y + 1.0),
                vel: dir * launch,
                radius: rng.range(1.5, 3.5),
            };
            if !self.push(droplet, cfg) {
                break;
            }
            thrown += 1;
        }
        thrown
    }

    /// Moves every droplet ballistically. A droplet that falls back below the
    /// surface is removed and kicks its column; walls bounce droplets back in.
    pub fn step(&mut self, dt: f32, gravity: f32, cfg: &SplashConfig, water: &mut WaterSurface) {
        let width = water.width();
        self.items.retain_mut(|d| {
            d.vel.y -= gravity * dt;
            d.pos += d.vel * dt;
            if d.pos.x < 0.0 {
                d.pos.x = -d.pos.x;
                d.vel.x = d.vel.x.abs();
            } else if d.pos.x > width {
                d.pos.x = 2.0 * width - d.pos.x;
                d.vel.x = -d.vel.x.abs();
            }
            let falling_in = d.vel.y < 0.0 && d.pos.y <= water.height_at(d.pos.x);
            if falling_in {
                let column = water.nearest_column(d.pos.x);
                water.add_velocity(column, d.vel.y * cfg.reentry_transfer);
            }
            !falling_in
        });
    }
}
