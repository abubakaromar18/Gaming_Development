mod common;

use common::{body, fluid, fold_half_turn, simulate, OPEN_WATER};
use spring_water::core::{Bounds, FlatSurface, Vec2};
use std::f32::consts::FRAC_PI_2;

const DT: f32 = 1.0 / 240.0;
const WATERLINE: f32 = 200.0;

/// Archimedes: a floating body sinks until it displaces its own weight, so
/// the submerged fraction equals the density ratio.
#[test]
fn floats_with_submerged_fraction_equal_to_density_ratio() {
    let surface = FlatSurface(WATERLINE);
    for density in [0.2, 0.5, 0.8] {
        let mut b = body(80.0, 40.0, density, Vec2::new(0.0, WATERLINE + 60.0), 0.0);
        simulate(&mut b, &surface, &fluid(), &OPEN_WATER, 40.0, DT);
        let draft = WATERLINE - b.bottom();
        let expected = density * 40.0;
        assert!(
            (draft - expected).abs() < 0.5,
            "density {density}: draft {draft}, expected {expected}"
        );
        assert!((b.submerged_fraction() - density).abs() < 0.02);
        assert!(b.vel.length() < 0.1, "still moving at {:?}", b.vel);
    }
}

#[test]
fn denser_than_water_sinks_to_the_floor_and_rests_flat() {
    let surface = FlatSurface(WATERLINE);
    let bounds = Bounds {
        left: -500.0,
        right: 500.0,
        floor: 0.0,
    };
    let mut b = body(50.0, 30.0, 2.0, Vec2::new(0.0, WATERLINE + 40.0), 0.4);
    simulate(&mut b, &surface, &fluid(), &bounds, 15.0, DT);
    assert!(b.bottom().abs() < 0.5, "bottom at {}", b.bottom());
    assert!(
        fold_half_turn(b.angle).abs() < 0.02
            || (fold_half_turn(b.angle).abs() - FRAC_PI_2).abs() < 0.02,
        "resting on a corner at angle {}",
        b.angle
    );
    assert!(
        b.vel.length() < 1.0,
        "still moving at {:?}, angle {}, bottom {}",
        b.vel,
        b.angle,
        b.bottom()
    );
    assert!((b.submerged_fraction() - 1.0).abs() < 1e-6);
}

#[test]
fn wide_crate_rights_itself() {
    // Metacentric height is positive for a wide, low box: tilting it moves
    // the centre of buoyancy outboard faster than the centre of mass.
    let surface = FlatSurface(WATERLINE);
    let mut b = body(90.0, 30.0, 0.5, Vec2::new(0.0, WATERLINE), 0.35);
    simulate(&mut b, &surface, &fluid(), &OPEN_WATER, 20.0, DT);
    assert!(
        fold_half_turn(b.angle).abs() < 0.02,
        "settled at {}",
        b.angle
    );
}

#[test]
fn tall_plank_tips_over_onto_its_side() {
    // Upright, the plank's centre of mass sits far above its centre of
    // buoyancy and the waterplane is narrow: unstable. A tiny nudge is
    // enough to send it over until it floats lying down.
    let surface = FlatSurface(WATERLINE);
    let mut b = body(16.0, 90.0, 0.5, Vec2::new(0.0, WATERLINE), 0.02);
    simulate(&mut b, &surface, &fluid(), &OPEN_WATER, 25.0, DT);
    let lean = fold_half_turn(b.angle).abs();
    assert!((lean - FRAC_PI_2).abs() < 0.05, "ended at {lean} rad");
}

#[test]
fn level_body_feels_no_torque_on_flat_water() {
    let surface = FlatSurface(WATERLINE);
    let mut b = body(60.0, 30.0, 0.5, Vec2::new(0.0, WATERLINE + 5.0), 0.0);
    simulate(&mut b, &surface, &fluid(), &OPEN_WATER, 5.0, DT);
    // Symmetric cells cancel; only float rounding is left.
    assert!(b.angle.abs() < 1e-6);
    assert!(b.angular_vel.abs() < 1e-6);
    assert!(b.vel.x.abs() < 1e-6);
}

#[test]
fn bodies_in_air_fall_freely() {
    let surface = FlatSurface(-1000.0);
    let f = fluid();
    let mut b = body(20.0, 20.0, 0.5, Vec2::new(0.0, 500.0), 0.0);
    simulate(&mut b, &surface, &f, &OPEN_WATER, 0.5, DT);
    assert_eq!(b.submerged_fraction(), 0.0);
    // Semi-implicit Euler: v = −g·t exactly; position within one step's worth.
    assert!((b.vel.y + f.gravity * 0.5).abs() < 1e-2);
    let expected = 500.0 - 0.5 * f.gravity * 0.25;
    assert!((b.pos.y - expected).abs() < f.gravity * 0.5 * DT);
}

#[test]
fn sample_grid_accounts_for_the_whole_body() {
    let deep = FlatSurface(1_000.0);
    let b = body(40.0, 20.0, 0.5, Vec2::new(0.0, 0.0), 0.7);
    let mut cells = Vec::new();
    b.sample_submerged(&deep, 8, 4, &mut cells);
    assert_eq!(cells.len(), 32);
    let area: f32 = cells.iter().map(|c| c.wet_area).sum();
    assert!((area - 800.0).abs() < 1e-2);

    b.sample_submerged(&FlatSurface(-1_000.0), 8, 4, &mut cells);
    assert!(cells.is_empty());
}

#[test]
fn wet_area_is_exact_for_a_level_box() {
    // The straddling row contributes exactly its wet share, so the sampled
    // area matches the true area at any waterline, not just at row edges.
    let b = body(40.0, 20.0, 0.5, Vec2::new(0.0, 0.0), 0.0);
    let mut cells = Vec::new();
    for line in [-10.0, -7.3, -2.5, 0.0, 3.1, 9.9] {
        b.sample_submerged(&FlatSurface(line), 4, 4, &mut cells);
        let area: f32 = cells.iter().map(|c| c.wet_area).sum();
        let expected = 40.0 * (line + 10.0);
        assert!(
            (area - expected).abs() < 1e-3,
            "line {line}: {area} vs {expected}"
        );
    }
}

#[test]
fn walls_keep_a_drifting_body_inside() {
    let surface = FlatSurface(WATERLINE);
    let bounds = Bounds {
        left: 0.0,
        right: 300.0,
        floor: 0.0,
    };
    let mut b = body(40.0, 20.0, 0.5, Vec2::new(150.0, WATERLINE), 0.0);
    b.vel = Vec2::new(900.0, 0.0);
    let mut cells = Vec::new();
    let f = fluid();
    for _ in 0..2400 {
        b.sample_submerged(&surface, f.sample_cols, f.sample_rows, &mut cells);
        b.integrate(DT, &surface, &f, &bounds, &cells);
        for c in b.corners() {
            assert!(c.x >= bounds.left - 1e-3 && c.x <= bounds.right + 1e-3);
        }
    }
}

#[test]
fn rejects_degenerate_specs() {
    use spring_water::core::{Body, BodyId, BodySpec, ConfigError};
    let bad = BodySpec {
        width: 0.0,
        height: 10.0,
        density: 1.0,
    };
    assert!(matches!(
        Body::new(BodyId(1), bad, Vec2::ZERO, 0.0),
        Err(ConfigError::OutOfRange { field: "width", .. })
    ));
    let ok = BodySpec {
        width: 10.0,
        height: 10.0,
        density: 1.0,
    };
    assert!(Body::new(BodyId(1), ok, Vec2::new(f32::NAN, 0.0), 0.0).is_err());
}
