//! Analytic two-bone inverse kinematics and procedural foot placement.
//!
//! Everything under [`core`] is pure Rust with no dependencies: no window,
//! no clock, no global RNG. The macroquad front end in `src/app/` turns the
//! keyboard and mouse into inputs, steps the [`core::Walker`] with an
//! explicit `dt` against a seeded [`core::Terrain`], and draws the result.

pub mod core;
