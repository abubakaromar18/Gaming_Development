//! Spring-based 2D water: a row of coupled springs for the surface,
//! ballistic spray for splashes, and grid-sampled buoyancy for floating
//! rigid bodies, with two-way coupling between bodies and water.
//!
//! Everything under [`core`] is pure Rust with no dependencies: no window,
//! no clock, no global RNG. The macroquad front end in `src/app/` turns the
//! mouse and keyboard into calls on a [`core::Pool`], steps it with an
//! explicit `dt`, and draws the result.

pub mod core;
