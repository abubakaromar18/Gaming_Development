use spring_water::core::{
    BodySpec, ConfigError, Pool, PoolConfig, PoolEvent, SplashSource, Surface, Vec2,
};

const DT: f32 = 1.0 / 120.0;

fn crate_spec(density: f32) -> BodySpec {
    BodySpec {
        width: 60.0,
        height: 40.0,
        density,
    }
}

fn run(pool: &mut Pool, seconds: f32) -> Vec<PoolEvent> {
    let mut events = Vec::new();
    for _ in 0..(seconds / DT).round() as usize {
        events.extend(pool.step(DT));
    }
    events
}

#[test]
fn dropped_crate_splashes_once_and_makes_waves() {
    let mut pool = Pool::new(PoolConfig::calm(), 1).unwrap();
    let x = pool.water().width() * 0.5;
    let id = pool
        .add_body(crate_spec(0.5), Vec2::new(x, 420.0), 0.0)
        .unwrap();
    let events = run(&mut pool, 1.5);

    let splashes: Vec<_> = events
        .iter()
        .filter(
            |e| matches!(e, PoolEvent::Splash { source: SplashSource::Body(b), .. } if *b == id),
        )
        .collect();
    assert_eq!(splashes.len(), 1, "{events:?}");
    let PoolEvent::Splash {
        speed, droplets, ..
    } = splashes[0];
    assert!(*speed > 300.0 && *droplets > 0);

    // The crate pushed the water: ripples reach well beyond its footprint.
    let far = pool.water().nearest_column(x + 200.0);
    let amplitude = pool.water().offsets()[far].abs();
    assert!(pool.water().max_amplitude() > 2.0);
    assert!(amplitude > 0.05, "ripple at +200 is only {amplitude}");
}

#[test]
fn floating_crate_settles_and_the_pool_goes_quiet() {
    let mut pool = Pool::new(PoolConfig::calm(), 2).unwrap();
    let x = pool.water().width() * 0.5;
    let id = pool
        .add_body(crate_spec(0.5), Vec2::new(x, 300.0), 0.0)
        .unwrap();
    run(&mut pool, 30.0);
    let b = pool.body(id).unwrap();
    assert!((b.submerged_fraction() - 0.5).abs() < 0.03);
    assert!(b.vel.length() < 1.0, "{:?}", b.vel);
    assert!(pool.water().max_amplitude() < 0.5);
    assert!(pool.droplets().is_empty());
}

#[test]
fn passing_wave_lifts_a_floating_crate() {
    let mut pool = Pool::new(PoolConfig::choppy(), 3).unwrap();
    let rest = pool.water().rest_height();
    let x = pool.water().width() * 0.7;
    let id = pool
        .add_body(crate_spec(0.5), Vec2::new(x, rest), 0.0)
        .unwrap();
    run(&mut pool, 6.0);
    let y0 = pool.body(id).unwrap().pos.y;

    // Launch a big swell from the left wall; the crate should ride it up.
    pool.disturb(40.0, 600.0, 80.0);
    let mut highest = y0;
    for _ in 0..(3.0 / DT) as usize {
        pool.step(DT);
        highest = highest.max(pool.body(id).unwrap().pos.y);
    }
    assert!(highest > y0 + 3.0, "crate rose only {}", highest - y0);
}

#[test]
fn crate_drifts_down_the_face_of_a_slope() {
    // Pressure along the surface normal has a sideways part on a slope, so
    // a crate on the right flank of a hump of water gets pushed right.
    let mut pool = Pool::new(PoolConfig::syrup(), 4).unwrap();
    let rest = pool.water().rest_height();
    let x = pool.water().width() * 0.5;
    let id = pool
        .add_body(crate_spec(0.5), Vec2::new(x + 60.0, rest), 0.0)
        .unwrap();
    pool.disturb(x, 900.0, 60.0);
    run(&mut pool, 0.4);
    let b = pool.body(id).unwrap();
    assert!(b.vel.x > 10.0, "sideways speed only {}", b.vel.x);
    assert!(b.pos.x > x + 60.0);
}

#[test]
fn hard_disturbance_throws_spray_that_falls_back_in() {
    let mut pool = Pool::new(PoolConfig::calm(), 5).unwrap();
    let event = pool
        .disturb(300.0, -800.0, 30.0)
        .expect("a hard hit splashes");
    let PoolEvent::Splash {
        droplets, source, ..
    } = event;
    assert_eq!(source, SplashSource::Disturbance);
    assert!(droplets > 0);
    assert_eq!(pool.droplets().len(), droplets);
    for d in pool.droplets() {
        assert!(d.vel.y > 0.0, "spray goes up");
    }
    run(&mut pool, 3.0);
    assert!(pool.droplets().is_empty(), "every droplet fell back in");
}

#[test]
fn gentle_disturbance_makes_ripples_but_no_spray() {
    let mut pool = Pool::new(PoolConfig::calm(), 6).unwrap();
    assert!(pool.disturb(300.0, -50.0, 30.0).is_none());
    assert!(pool.droplets().is_empty());
    run(&mut pool, 0.2);
    assert!(pool.water().max_amplitude() > 0.1);
}

#[test]
fn raindrops_ruffle_the_surface() {
    let mut pool = Pool::new(PoolConfig::calm(), 7).unwrap();
    for _ in 0..50 {
        assert!(pool.rain(400.0, 300.0, 400.0));
    }
    run(&mut pool, 1.5);
    assert!(pool.droplets().is_empty());
    assert!(pool.water().max_amplitude() > 0.05);
}

#[test]
fn spray_respects_the_particle_budget() {
    let mut cfg = PoolConfig::calm();
    cfg.splash.max_alive = 30;
    let mut pool = Pool::new(cfg, 8).unwrap();
    for i in 0..20 {
        pool.disturb(100.0 + 30.0 * i as f32, -2_000.0, 30.0);
    }
    assert_eq!(pool.droplets().len(), 30);
    assert!(!pool.rain(400.0, 300.0, 400.0));
}

#[test]
fn body_limit_is_enforced() {
    let mut cfg = PoolConfig::calm();
    cfg.max_bodies = 2;
    let mut pool = Pool::new(cfg, 9).unwrap();
    pool.add_body(crate_spec(0.5), Vec2::new(100.0, 300.0), 0.0)
        .unwrap();
    pool.add_body(crate_spec(0.5), Vec2::new(300.0, 300.0), 0.0)
        .unwrap();
    assert_eq!(
        pool.add_body(crate_spec(0.5), Vec2::new(500.0, 300.0), 0.0),
        Err(ConfigError::TooManyBodies(2))
    );
    pool.clear_bodies();
    assert!(pool
        .add_body(crate_spec(0.5), Vec2::new(500.0, 300.0), 0.0)
        .is_ok());
}

#[test]
fn invalid_config_is_rejected_up_front() {
    let mut cfg = PoolConfig::calm();
    cfg.water.max_substep = 0.1;
    assert!(matches!(
        Pool::new(cfg, 0),
        Err(ConfigError::Unstable { .. })
    ));
}

#[test]
fn same_seed_and_inputs_replay_bit_for_bit() {
    let script = |seed| {
        let mut pool = Pool::new(PoolConfig::choppy(), seed).unwrap();
        pool.add_body(crate_spec(0.4), Vec2::new(200.0, 450.0), 0.3)
            .unwrap();
        pool.add_body(crate_spec(1.4), Vec2::new(600.0, 380.0), -0.2)
            .unwrap();
        let mut events = Vec::new();
        for frame in 0..600 {
            if frame % 20 == 0 {
                pool.rain(450.0, 250.0, 400.0);
            }
            if frame == 100 {
                events.extend(pool.disturb(480.0, -900.0, 40.0));
            }
            events.extend(pool.step(DT));
        }
        (pool, events)
    };
    let (a, ea) = script(42);
    let (b, eb) = script(42);
    assert_eq!(ea, eb);
    assert_eq!(a.water().offsets(), b.water().offsets());
    assert_eq!(a.bodies(), b.bodies());
    assert_eq!(a.droplets(), b.droplets());

    let (c, _) = script(43);
    assert_ne!(
        a.droplets(),
        c.droplets(),
        "a different seed changes the spray"
    );
}

#[test]
fn reset_clears_everything() {
    let mut pool = Pool::new(PoolConfig::calm(), 10).unwrap();
    pool.add_body(crate_spec(0.5), Vec2::new(300.0, 400.0), 0.0)
        .unwrap();
    run(&mut pool, 1.0);
    pool.disturb(500.0, -900.0, 30.0);
    pool.reset();
    assert!(pool.bodies().is_empty());
    assert!(pool.droplets().is_empty());
    assert_eq!(pool.water().max_amplitude(), 0.0);
}

/// Every body at once, of every density, with rain and repeated slams,
/// for a simulated minute at an uneven frame rate. Nothing may go
/// non-finite, leave the pool, or fall through the floor.
#[test]
fn stress_full_pool_stays_finite_and_contained() {
    let cfg = PoolConfig::choppy();
    let max = cfg.max_bodies;
    let mut pool = Pool::new(cfg, 11).unwrap();
    let width = pool.water().width();
    for i in 0..max {
        let x = 40.0 + (width - 80.0) * i as f32 / (max - 1) as f32;
        let spec = BodySpec {
            width: 20.0 + (i % 5) as f32 * 12.0,
            height: 14.0 + (i % 3) as f32 * 18.0,
            density: [0.2, 0.5, 0.8, 1.3, 3.0][i % 5],
        };
        pool.add_body(
            spec,
            Vec2::new(x, 300.0 + (i % 4) as f32 * 60.0),
            i as f32 * 0.4,
        )
        .unwrap();
    }
    let frames = [1.0 / 144.0, 1.0 / 60.0, 1.0 / 30.0, 1.0 / 90.0];
    let mut t = 0.0;
    let mut frame = 0;
    while t < 60.0 {
        let dt = frames[frame % frames.len()];
        if frame % 3 == 0 {
            pool.rain(500.0, 200.0, 420.0);
        }
        if frame % 240 == 0 {
            pool.disturb(width * ((frame / 240) % 7) as f32 / 6.0, -1_200.0, 50.0);
        }
        pool.step(dt);
        t += dt;
        frame += 1;

        let water = pool.water();
        assert!(water.offsets().iter().all(|x| x.is_finite()));
        for b in pool.bodies() {
            assert!(b.pos.is_finite() && b.angle.is_finite());
            for c in b.corners() {
                assert!(
                    c.x > -0.5 && c.x < width + 0.5,
                    "body {:?} left the pool",
                    b.id()
                );
                assert!(c.y > -0.5, "body {:?} fell through the floor", b.id());
            }
        }
        assert!(pool.droplets().len() <= pool.config().splash.max_alive);
    }
    // Heavy bodies ended on the floor, light ones at the surface.
    for b in pool.bodies() {
        let surface = pool.water().height_at(b.pos.x);
        if b.spec().density > 1.0 {
            assert!(b.bottom() < 2.0, "{:?} should have sunk", b.id());
        } else {
            assert!(b.pos.y > surface - b.spec().width.max(b.spec().height));
        }
    }
}
