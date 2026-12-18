mod common;

use common::{approx, run};
use two_bone_ik::core::{
    FlatGround, FootPhase, Ground, Terrain, Vec2, WalkEvent, Walker, WalkerConfig,
};

const DT: f32 = 1.0 / 120.0;

fn presets() -> [(&'static str, WalkerConfig); 2] {
    [
        ("biped", WalkerConfig::biped()),
        ("quadruped", WalkerConfig::quadruped()),
    ]
}

fn terrains() -> [(&'static str, Terrain); 2] {
    [
        ("hills", Terrain::hills(11)),
        ("stairs", Terrain::stairs(11)),
    ]
}

#[test]
fn stands_still_on_flat_ground() {
    let ground = FlatGround { y: 20.0 };
    for (name, cfg) in presets() {
        let ride = cfg.ride_height;
        let mut w = Walker::new(cfg, 0.0, &ground).unwrap();
        let events = run(&mut w, &ground, 2.0, DT, 0.0, |_| {});
        assert!(events.is_empty(), "{name} fidgets: {events:?}");
        assert!(approx(w.pelvis().y, 20.0 + ride, 1e-3), "{name}");
        for leg in w.legs() {
            assert!(leg.is_planted());
            assert_eq!(leg.foot.y, 20.0);
            assert!(leg.pose.reached, "{name}");
        }
    }
}

#[test]
fn planted_feet_never_slide() {
    for (name, cfg) in presets() {
        for (tname, ground) in terrains() {
            let mut w = Walker::new(cfg.clone(), 0.0, &ground).unwrap();
            let mut prev: Vec<(bool, Vec2)> =
                w.legs().iter().map(|l| (l.is_planted(), l.foot)).collect();
            run(&mut w, &ground, 12.0, DT, 1.0, |w| {
                for (i, leg) in w.legs().iter().enumerate() {
                    if leg.is_planted() && prev[i].0 {
                        assert_eq!(leg.foot, prev[i].1, "{name}/{tname} leg {i} slid");
                    }
                    prev[i] = (leg.is_planted(), leg.foot);
                }
            });
        }
    }
}

#[test]
fn feet_land_on_the_terrain_and_swing_above_it() {
    for (name, cfg) in presets() {
        for (tname, ground) in terrains() {
            let mut w = Walker::new(cfg.clone(), 0.0, &ground).unwrap();
            let mut landings = 0;
            let events = run(&mut w, &ground, 12.0, DT, 1.0, |w| {
                for leg in w.legs() {
                    let floor = ground.height(leg.foot.x);
                    if leg.is_planted() {
                        assert!(
                            approx(leg.foot.y, floor, 1e-3),
                            "{name}/{tname} planted off ground"
                        );
                    } else {
                        assert!(
                            leg.foot.y >= floor - 1e-3,
                            "{name}/{tname} swing clipped ground"
                        );
                    }
                }
            });
            for e in &events {
                if let WalkEvent::FootPlanted { at, .. } = e {
                    assert!(approx(at.y, ground.height(at.x), 1e-3));
                    landings += 1;
                }
            }
            assert!(landings > 20, "{name}/{tname} only {landings} steps");
        }
    }
}

#[test]
fn exclusive_legs_are_never_airborne_together() {
    for (name, cfg) in presets() {
        let ground = Terrain::stairs(4);
        let pairs: Vec<(usize, usize)> = cfg
            .legs
            .iter()
            .enumerate()
            .flat_map(|(i, l)| l.exclusive_with.iter().map(move |&o| (i, o)))
            .collect();
        let mut w = Walker::new(cfg, 0.0, &ground).unwrap();
        run(&mut w, &ground, 10.0, DT, 1.0, |w| {
            for &(a, b) in &pairs {
                assert!(
                    w.legs()[a].is_planted() || w.legs()[b].is_planted(),
                    "{name}: legs {a} and {b} both in the air"
                );
            }
        });
    }
}

#[test]
fn biped_alternates_legs() {
    let ground = Terrain::hills(2);
    let mut w = Walker::new(WalkerConfig::biped(), 0.0, &ground).unwrap();
    let events = run(&mut w, &ground, 8.0, DT, 1.0, |_| {});
    let starts: Vec<usize> = events
        .iter()
        .filter_map(|e| match e {
            WalkEvent::StepStarted { leg } => Some(*leg),
            _ => None,
        })
        .collect();
    assert!(starts.len() > 15);
    assert!(
        starts.windows(2).all(|p| p[0] != p[1]),
        "not alternating: {starts:?}"
    );
}

#[test]
fn planted_legs_stay_within_reach_by_crouching() {
    for (name, cfg) in presets() {
        for (tname, ground) in terrains() {
            let mut w = Walker::new(cfg.clone(), 0.0, &ground).unwrap();
            let mut crouched = false;
            run(&mut w, &ground, 15.0, DT, 1.0, |w| {
                for (i, leg) in w.legs().iter().enumerate() {
                    if leg.is_planted() {
                        let reach = w.chains()[i].max_reach();
                        let err = leg.pose.error(leg.foot);
                        assert!(err < 0.02 * reach, "{name}/{tname} leg {i} misses by {err}");
                    }
                }
                let hip_ground = ground.height(w.pelvis().x);
                if w.pelvis().y < hip_ground + w.config().ride_height - 5.0 {
                    crouched = true;
                }
            });
            assert!(crouched, "{name}/{tname} never had to crouch");
        }
    }
}

#[test]
fn knees_point_the_way_the_leg_is_configured() {
    for (name, cfg) in presets() {
        let ground = Terrain::hills(8);
        let mut w = Walker::new(cfg, 0.0, &ground).unwrap();
        // Walk right, then turn round and walk left.
        for throttle in [1.0, -1.0] {
            run(&mut w, &ground, 5.0, DT, throttle, |w| {
                for (i, leg) in w.legs().iter().enumerate() {
                    if leg.pose.joint_bend < 0.05 {
                        continue; // nearly straight: side is meaningless
                    }
                    let p = leg.pose;
                    let side = (p.end - p.root).cross(p.joint - p.root);
                    let forward = if w.config().legs[i].knee_forward {
                        1.0
                    } else {
                        -1.0
                    };
                    // Hip above foot: a knee in front (facing +x) is CCW.
                    assert!(
                        side * w.facing() * forward > 0.0,
                        "{name} leg {i} knee flipped"
                    );
                }
            });
            assert_eq!(w.facing(), throttle);
        }
    }
}

#[test]
fn reaches_top_speed_and_covers_the_distance() {
    let ground = Terrain::hills(1);
    let cfg = WalkerConfig::biped();
    let (v, a) = (cfg.max_speed, cfg.acceleration);
    let mut w = Walker::new(cfg, 0.0, &ground).unwrap();
    run(&mut w, &ground, 6.0, DT, 1.0, |_| {});
    // Accelerate for v/a seconds, cruise for the rest.
    let ramp = v / a;
    let expected = 0.5 * v * ramp + v * (6.0 - ramp);
    assert!(approx(w.velocity(), v, 1e-3));
    assert!(
        approx(w.pelvis().x, expected, 1.0),
        "{} vs {expected}",
        w.pelvis().x
    );
}

#[test]
fn stopping_settles_the_feet_under_the_body() {
    for (name, cfg) in presets() {
        let ground = Terrain::hills(21);
        let mut w = Walker::new(cfg, 0.0, &ground).unwrap();
        run(&mut w, &ground, 3.3, DT, 1.0, |_| {});
        run(&mut w, &ground, 2.0, DT, 0.0, |_| {});
        let late = run(&mut w, &ground, 1.0, DT, 0.0, |_| {});
        assert!(late.is_empty(), "{name} still stepping after stopping");
        let settle = w.config().step_threshold * 0.25;
        for (i, leg) in w.legs().iter().enumerate() {
            assert!(leg.is_planted());
            assert!(
                (leg.foot.x - w.neutral_x(i)).abs() <= settle + 1e-3,
                "{name} leg {i}"
            );
        }
    }
}

#[test]
fn same_inputs_same_walk() {
    let ground = Terrain::stairs(77);
    let script = |w: &mut Walker| {
        let mut events = Vec::new();
        for i in 0..2000 {
            let throttle = ((i / 300) as f32 * 1.7).sin();
            events.extend(w.step(DT, throttle, &ground));
        }
        events
    };
    let mut a = Walker::new(WalkerConfig::quadruped(), 0.0, &ground).unwrap();
    let mut b = Walker::new(WalkerConfig::quadruped(), 0.0, &ground).unwrap();
    assert_eq!(script(&mut a), script(&mut b));
    assert_eq!(a.pelvis(), b.pelvis());
    assert_eq!(a.legs(), b.legs());
}

#[test]
fn gait_is_similar_across_frame_rates() {
    let ground = Terrain::hills(3);
    let count = |dt: f32| {
        let mut w = Walker::new(WalkerConfig::biped(), 0.0, &ground).unwrap();
        let events = run(&mut w, &ground, 10.0, dt, 1.0, |_| {});
        let steps = events
            .iter()
            .filter(|e| matches!(e, WalkEvent::FootPlanted { .. }))
            .count();
        (steps as f32, w.pelvis().x)
    };
    let (slow_steps, slow_x) = count(1.0 / 30.0);
    let (fast_steps, fast_x) = count(1.0 / 240.0);
    assert!(approx(slow_x, fast_x, 3.0), "distance {slow_x} vs {fast_x}");
    assert!(
        (slow_steps - fast_steps).abs() <= 0.1 * fast_steps,
        "steps {slow_steps} vs {fast_steps}"
    );
}

#[test]
fn without_foot_placement_feet_ignore_the_ground() {
    let ground = Terrain::stairs(5);
    let mut w = Walker::new(WalkerConfig::biped(), 0.0, &ground).unwrap();
    w.set_foot_placement(false);
    let mut worst: f32 = 0.0;
    run(&mut w, &ground, 10.0, DT, 1.0, |w| {
        for leg in w.legs().iter().filter(|l| l.is_planted()) {
            // Feet sit on a plane fixed under the pelvis...
            assert!(approx(
                leg.foot.y,
                w.pelvis().y - w.config().ride_height,
                1e-3
            ));
            worst = worst.max((leg.foot.y - ground.height(leg.foot.x)).abs());
        }
    });
    // ...so on uneven ground they visibly sink in or hover.
    assert!(worst > 8.0, "feet only {worst} off the ground");

    // Turning it back on lands the next steps on the real surface.
    w.set_foot_placement(true);
    run(&mut w, &ground, 2.0, DT, 1.0, |_| {});
    let events = run(&mut w, &ground, 1.0, DT, 1.0, |_| {});
    for e in events {
        if let WalkEvent::FootPlanted { at, .. } = e {
            assert!(approx(at.y, ground.height(at.x), 1e-3));
        }
    }
}

#[test]
fn bad_inputs_are_harmless() {
    let ground = FlatGround { y: 0.0 };
    let mut w = Walker::new(WalkerConfig::biped(), 0.0, &ground).unwrap();
    let before = w.clone();
    w.step(-1.0, f32::NAN, &ground);
    w.step(f32::NAN, 0.0, &ground);
    assert_eq!(w.pelvis(), before.pelvis());
    w.step(DT, 50.0, &ground); // clamped to 1
    assert!(w.velocity() <= w.config().max_speed);
    assert!(w
        .legs()
        .iter()
        .all(|l| l.foot.is_finite() && l.pose.joint.is_finite()));
}

#[test]
fn swing_follows_an_arc_and_retargets() {
    let ground = FlatGround { y: 0.0 };
    let mut w = Walker::new(WalkerConfig::biped(), 0.0, &ground).unwrap();
    let mut peak: f32 = 0.0;
    run(&mut w, &ground, 3.0, DT, 1.0, |w| {
        for leg in w.legs() {
            if let FootPhase::Swing { to, .. } = leg.phase {
                peak = peak.max(leg.foot.y);
                assert_eq!(to.y, 0.0);
            }
        }
    });
    let h = w.config().step_height;
    assert!(peak > 0.9 * h && peak <= h + 1e-3, "peak lift {peak}");
}
