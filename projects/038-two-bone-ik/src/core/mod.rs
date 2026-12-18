//! Pure simulation: no window, no clock, no global RNG.
//!
//! Coordinates are y-up (height grows upward) and in world units that the
//! demo draws as pixels. The renderer flips y when it draws.

pub mod config;
pub mod ground;
pub mod math;
pub mod rng;
pub mod terrain;
pub mod two_bone;
pub mod walker;

pub use config::{ConfigError, LegSpec, WalkerConfig};
pub use ground::{FlatGround, Ground};
pub use math::Vec2;
pub use rng::{hash_unit, SplitMix64};
pub use terrain::{Terrain, TerrainLayer};
pub use two_bone::{Bend, ChainError, IkSolution, TwoBoneChain};
pub use walker::{FootPhase, LegState, WalkEvent, Walker};
