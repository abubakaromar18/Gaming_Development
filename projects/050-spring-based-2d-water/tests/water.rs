use spring_water::core::{PoolConfig, Surface, WaterConfig, WaterSurface};

fn calm() -> WaterConfig {
    PoolConfig::calm().water
}

fn run(water: &mut WaterSurface, seconds: f32, dt: f32) {
    let steps = (seconds / dt).round() as usize;
    for _ in 0..steps {
        water.step(dt);
    }
}

#[test]
fn still_water_stays_still() {
    let mut w = WaterSurface::new(calm()).unwrap();
    run(&mut w, 5.0, 1.0 / 60.0);
    assert_eq!(w.max_amplitude(), 0.0);
    assert_eq!(w.energy(), 0.0);
    let mid = w.width() * 0.5;
    assert_eq!(w.height_at(mid), w.rest_height());
}

#[test]
fn damped_ripple_loses_energy_and_settles() {
    let mut w = WaterSurface::new(calm()).unwrap();
    w.impulse(w.width() * 0.5, -300.0, 30.0);
    let start = w.energy();
    let mut previous = start;
    // Symplectic Euler's measured energy wobbles by a fraction of a percent
    // within an oscillation, so check the trend every half second rather
    // than frame to frame.
    for _ in 0..40 {
        run(&mut w, 0.5, 1.0 / 60.0);
        let e = w.energy();
        assert!(e < previous, "energy rose: {previous} -> {e}");
        previous = e;
    }
    assert!(
        previous < start * 1e-3,
        "{previous} of {start} left after 20 s"
    );
}

#[test]
fn undamped_surface_neither_gains_nor_loses_energy() {
    let mut cfg = calm();
    cfg.damping = 0.0;
    let mut w = WaterSurface::new(cfg).unwrap();
    w.impulse(w.width() * 0.3, -200.0, 24.0);
    // Let the impulse turn into a travelling wave first: the kinetic
    // energy just injected is measured at a half-step offset by the
    // integrator, so compare from a settled baseline.
    run(&mut w, 0.5, 1.0 / 120.0);
    let baseline = w.energy();
    for _ in 0..20 {
        run(&mut w, 1.0, 1.0 / 120.0);
        let ratio = w.energy() / baseline;
        assert!((0.97..1.03).contains(&ratio), "energy drifted to {ratio}");
    }
}

#[test]
fn neighbour_springs_conserve_total_momentum() {
    let mut cfg = calm();
    cfg.stiffness = 0.0;
    cfg.damping = 0.0;
    let mut w = WaterSurface::new(cfg).unwrap();
    w.impulse(w.width() * 0.25, -150.0, 40.0);
    let p0 = w.total_velocity();
    run(&mut w, 3.0, 1.0 / 60.0);
    assert!((w.total_velocity() - p0).abs() <= p0.abs() * 1e-3);
}

#[test]
fn ripple_spreads_symmetrically_from_the_centre() {
    let mut w = WaterSurface::new(calm()).unwrap();
    let centre = w.columns() / 2;
    w.impulse(w.column_x(centre), -250.0, 20.0);
    run(&mut w, 0.6, 1.0 / 120.0);
    let offsets = w.offsets();
    for d in 1..centre {
        let (l, r) = (offsets[centre - d], offsets[centre + d]);
        assert!(
            (l - r).abs() <= 1e-3 * (1.0 + l.abs()),
            "asymmetric at ±{d}: {l} vs {r}"
        );
    }
}

#[test]
fn wave_front_travels_at_spacing_times_root_spread() {
    let mut cfg = calm();
    cfg.stiffness = 0.0;
    cfg.damping = 0.0;
    let speed = cfg.spacing * cfg.spread.sqrt();
    let mut w = WaterSurface::new(cfg).unwrap();
    w.impulse(0.0, -200.0, 12.0);
    let probe = w.width() * 0.6;
    let column = w.nearest_column(probe);
    let mut arrival = None;
    let dt = 1.0 / 480.0;
    for step in 1..=(3 * 480) {
        w.step(dt);
        if arrival.is_none() && w.offsets()[column].abs() > 0.5 {
            arrival = Some(step as f32 * dt);
        }
    }
    let arrival = arrival.expect("the wave never reached the probe");
    let expected = probe / speed;
    assert!(
        (arrival - expected).abs() < expected * 0.15,
        "arrived after {arrival} s, expected about {expected} s"
    );
}

#[test]
fn reflective_walls_bounce_the_wave_back() {
    let mut cfg = calm();
    cfg.damping = 0.0;
    let mut w = WaterSurface::new(cfg).unwrap();
    // A wave launched near the left wall and the same wave measured after
    // it has had time to bounce: energy must still be in the pool, not
    // lost through the wall.
    w.impulse(30.0, -200.0, 20.0);
    run(&mut w, 0.3, 1.0 / 120.0);
    let before = w.energy();
    run(&mut w, 6.0, 1.0 / 120.0);
    assert!(w.energy() > before * 0.97);
}

#[test]
fn result_is_nearly_independent_of_frame_rate() {
    let mut a = WaterSurface::new(calm()).unwrap();
    let mut b = WaterSurface::new(calm()).unwrap();
    for w in [&mut a, &mut b] {
        w.impulse(400.0, -250.0, 30.0);
    }
    // Both run at the same 240 Hz substep internally; only the frame size
    // differs, so the results match to rounding.
    run(&mut a, 2.0, 1.0 / 30.0);
    run(&mut b, 2.0, 1.0 / 240.0);
    for (x, y) in a.offsets().iter().zip(b.offsets()) {
        assert!((x - y).abs() < 1e-3, "{x} vs {y}");
    }
}

#[test]
fn a_huge_frame_is_split_into_stable_substeps() {
    let mut w = WaterSurface::new(calm()).unwrap();
    w.impulse(300.0, -400.0, 30.0);
    let e0 = w.energy();
    w.step(0.5);
    assert!(w.offsets().iter().all(|x| x.is_finite()));
    assert!(w.energy() <= e0);
}

#[test]
fn zero_and_negative_dt_do_nothing() {
    let mut w = WaterSurface::new(calm()).unwrap();
    w.impulse(300.0, -100.0, 30.0);
    let before = w.clone();
    w.step(0.0);
    w.step(-1.0);
    assert_eq!(w.offsets(), before.offsets());
    assert_eq!(w.velocities(), before.velocities());
}

#[test]
fn surface_never_sinks_through_the_floor() {
    let mut w = WaterSurface::new(calm()).unwrap();
    w.impulse(300.0, -50_000.0, 30.0);
    for _ in 0..240 {
        w.step(1.0 / 120.0);
        for i in 0..w.columns() {
            assert!(w.height(i) >= 0.0);
        }
    }
}

#[test]
fn sampling_interpolates_between_columns_and_clamps_outside() {
    let mut w = WaterSurface::new(calm()).unwrap();
    w.add_velocity(10, -100.0);
    w.step(1.0 / 120.0);
    let x10 = w.column_x(10);
    let x11 = w.column_x(11);
    let mid = 0.5 * (x10 + x11);
    let expected = 0.5 * (w.height(10) + w.height(11));
    assert!((w.height_at(mid) - expected).abs() < 1e-4);
    assert!(((w.height(11) - w.height(10)) / (x11 - x10) - w.slope_at(mid)).abs() < 1e-4);
    assert_eq!(w.height_at(-50.0), w.height(0));
    assert_eq!(w.height_at(w.width() + 50.0), w.height(w.columns() - 1));
    assert_eq!(w.nearest_column(-10.0), 0);
    assert_eq!(w.nearest_column(1e6), w.columns() - 1);
}

#[test]
fn impulse_is_tapered_with_no_hard_edge() {
    let mut w = WaterSurface::new(calm()).unwrap();
    let x = w.column_x(80);
    w.impulse(x, -100.0, 30.0);
    let v = w.velocities();
    assert!((v[80] + 100.0).abs() < 1e-4, "full strength at the centre");
    // Five columns out (30 units) is the edge of the radius: zero.
    assert_eq!(v[75], 0.0);
    assert_eq!(v[85], 0.0);
    // Monotone taper in between.
    for d in 0..5 {
        assert!(v[80 + d].abs() > v[81 + d].abs());
    }
}

#[test]
fn reset_flattens_the_surface() {
    let mut w = WaterSurface::new(calm()).unwrap();
    w.impulse(300.0, -100.0, 30.0);
    run(&mut w, 0.5, 1.0 / 60.0);
    w.reset();
    assert_eq!(w.max_amplitude(), 0.0);
    assert_eq!(w.energy(), 0.0);
}
