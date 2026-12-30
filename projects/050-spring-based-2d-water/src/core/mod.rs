//! Pure simulation: no window, no clock, no global RNG.
//!
//! Coordinates are y-up with the pool floor at `y = 0` and the left wall at
//! `x = 0`, in world units the demo draws as pixels. The renderer flips y.

pub mod body;
pub mod config;
pub mod droplets;
pub mod math;
pub mod pool;
pub mod rng;
pub mod water;

pub use body::{Body, BodyId, BodySpec, Bounds, SubmergedCell};
pub use config::{ConfigError, FluidConfig, PoolConfig, SplashConfig, WaterConfig};
pub use droplets::{Droplet, Droplets};
pub use math::Vec2;
pub use pool::{Pool, PoolEvent, SplashSource};
pub use rng::SplitMix64;
pub use water::{FlatSurface, Surface, WaterSurface};
