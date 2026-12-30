#![allow(dead_code)] // each test binary uses a different subset

use spring_water::core::{Body, BodyId, BodySpec, Bounds, FluidConfig, PoolConfig, Surface, Vec2};

pub fn fluid() -> FluidConfig {
    PoolConfig::calm().fluid
}

/// A big empty tank so walls and floor stay out of the way.
pub const OPEN_WATER: Bounds = Bounds {
    left: -10_000.0,
    right: 10_000.0,
    floor: -10_000.0,
};

pub fn body(width: f32, height: f32, density: f32, pos: Vec2, angle: f32) -> Body {
    Body::new(
        BodyId(0),
        BodySpec {
            width,
            height,
            density,
        },
        pos,
        angle,
    )
    .unwrap()
}

/// Steps a lone body against a surface that doesn't react to it.
pub fn simulate(
    body: &mut Body,
    surface: &dyn Surface,
    fluid: &FluidConfig,
    bounds: &Bounds,
    seconds: f32,
    dt: f32,
) {
    let mut cells = Vec::new();
    let steps = (seconds / dt).round() as usize;
    for _ in 0..steps {
        body.sample_submerged(surface, fluid.sample_cols, fluid.sample_rows, &mut cells);
        body.integrate(dt, surface, fluid, bounds, &cells);
    }
}

/// Angle folded into (−π/2, π/2]: a box looks the same every half turn.
pub fn fold_half_turn(angle: f32) -> f32 {
    use std::f32::consts::PI;
    let a = angle.rem_euclid(PI);
    if a > PI / 2.0 {
        a - PI
    } else {
        a
    }
}
