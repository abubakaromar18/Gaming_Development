mod common;

use common::approx;
use std::f32::consts::PI;
use two_bone_ik::core::{Bend, SplitMix64, TwoBoneChain, Vec2};

fn chain(upper: f32, lower: f32) -> TwoBoneChain {
    TwoBoneChain::new(upper, lower).unwrap()
}

#[test]
fn reaches_every_reachable_target_exactly() {
    // 100k random chains, roots and targets; every reachable target is hit
    // with both bend directions and the bones keep their lengths.
    let mut rng = SplitMix64::new(38);
    for _ in 0..100_000 {
        let c = chain(rng.range(5.0, 120.0), rng.range(5.0, 120.0));
        let root = Vec2::new(rng.range(-500.0, 500.0), rng.range(-500.0, 500.0));
        let d = rng.range(c.min_reach() + 0.01, c.max_reach() - 0.01);
        let target = root + Vec2::from_angle(rng.range(-PI, PI)) * d;
        for bend in [Bend::Clockwise, Bend::CounterClockwise] {
            let s = c.solve(root, target, bend);
            assert!(s.reached);
            let scale = c.max_reach();
            assert!(
                s.error(target) <= 2e-4 * scale + 1e-3,
                "error {}",
                s.error(target)
            );
            assert!(approx(s.root.distance(s.joint), c.upper(), 1e-3 * scale));
            assert!(approx(s.joint.distance(s.end), c.lower(), 1e-3 * scale));
        }
    }
}

#[test]
fn angles_reproduce_the_positions() {
    let c = chain(3.0, 2.0);
    let root = Vec2::new(1.0, 1.0);
    let s = c.solve(root, Vec2::new(4.0, 3.0), Bend::CounterClockwise);
    let joint = root + Vec2::from_angle(s.upper_angle) * 3.0;
    let end = joint + Vec2::from_angle(s.lower_angle) * 2.0;
    assert!(joint.distance(s.joint) < 1e-5);
    assert!(end.distance(s.end) < 1e-5);
}

#[test]
fn bend_picks_the_side_of_the_joint() {
    let c = chain(1.0, 1.0);
    let target = Vec2::new(1.5, 0.0);
    let ccw = c.solve(Vec2::ZERO, target, Bend::CounterClockwise);
    let cw = c.solve(Vec2::ZERO, target, Bend::Clockwise);
    assert!(ccw.joint.y > 0.0);
    assert!(cw.joint.y < 0.0);
    // Mirror images across the root→target line.
    assert!(approx(ccw.joint.x, cw.joint.x, 1e-5));
    assert!(approx(ccw.joint.y, -cw.joint.y, 1e-5));
    assert!(approx(ccw.joint_bend, cw.joint_bend, 1e-5));
}

#[test]
fn pole_chooses_the_knee_side_and_ambiguity_keeps_the_fallback() {
    let hip = Vec2::new(0.0, 10.0);
    let foot = Vec2::new(0.0, 0.0);
    // Hip above foot, pole in front (+x): the knee should point +x.
    let bend = Bend::toward_pole(hip, foot, Vec2::new(5.0, 5.0), Bend::Clockwise);
    let s = chain(6.0, 6.0).solve(hip, foot, bend);
    assert!(s.joint.x > 0.0);
    let behind = Bend::toward_pole(hip, foot, Vec2::new(-5.0, 5.0), bend);
    assert_eq!(behind, bend.flipped());
    // A pole on the hip→foot line says nothing; keep what we had.
    assert_eq!(
        Bend::toward_pole(hip, foot, Vec2::new(0.0, 3.0), behind),
        behind
    );
}

#[test]
fn unreachable_target_straightens_the_chain_toward_it() {
    let c = chain(3.0, 2.0);
    let target = Vec2::new(30.0, 40.0); // 50 away, reach is 5
    let s = c.solve(Vec2::ZERO, target, Bend::Clockwise);
    assert!(!s.reached);
    assert!(s.joint_bend.abs() < 1e-3, "straight, bend {}", s.joint_bend);
    let dir = target.normalized_or(Vec2::X);
    assert!(s.end.distance(dir * 5.0) < 1e-3);
    assert!(approx(s.error(target), 45.0, 1e-3));
}

#[test]
fn target_inside_minimum_reach_folds_the_chain() {
    let c = chain(5.0, 2.0); // can't get closer than 3
    let s = c.solve(Vec2::ZERO, Vec2::new(1.0, 0.0), Bend::CounterClockwise);
    assert!(!s.reached);
    assert!(approx(s.joint_bend, PI, 1e-3), "fully folded");
    assert!(s.end.distance(Vec2::new(3.0, 0.0)) < 1e-3);
}

#[test]
fn target_on_the_root_is_finite() {
    let c = chain(2.0, 2.0);
    let s = c.solve(Vec2::new(4.0, 4.0), Vec2::new(4.0, 4.0), Bend::Clockwise);
    assert!(s.joint.is_finite() && s.end.is_finite());
    assert!(s.end.distance(Vec2::new(4.0, 4.0)) < 1e-3);
}

#[test]
fn degenerate_triangles_never_produce_nan() {
    let c = chain(1.0, 1.0);
    for d in [0.0, 1e-7, 1e-3, 1.999_999, 2.0, 2.000_001, 1e6] {
        let s = c.solve(Vec2::ZERO, Vec2::new(d, 0.0), Bend::Clockwise);
        assert!(s.joint.is_finite() && s.end.is_finite(), "NaN at d = {d}");
        assert!(s.upper_angle.is_finite() && s.lower_angle.is_finite());
    }
}

/// Largest per-step change in knee bend while a target slides out
/// through full extension.
fn worst_knee_speed(c: &TwoBoneChain) -> f32 {
    let mut prev = c
        .solve(Vec2::ZERO, Vec2::new(1.5, 0.0), Bend::Clockwise)
        .joint_bend;
    let mut worst: f32 = 0.0;
    for i in 1..=5000 {
        let x = 1.5 + i as f32 * 0.0002; // 1.5 → 2.5
        let bend = c
            .solve(Vec2::ZERO, Vec2::new(x, 0.0), Bend::Clockwise)
            .joint_bend;
        worst = worst.max((bend - prev).abs());
        prev = bend;
    }
    worst
}

#[test]
fn soft_reach_removes_the_knee_pop() {
    let hard = chain(1.0, 1.0);
    let soft = hard.with_softness(0.1).unwrap();
    let hard_pop = worst_knee_speed(&hard);
    let soft_pop = worst_knee_speed(&soft);
    // Hard IK snaps the last stretch of bend in one step; soft IK spreads
    // it out by more than an order of magnitude.
    assert!(
        hard_pop > 10.0 * soft_pop,
        "hard {hard_pop} vs soft {soft_pop}"
    );
    // And a soft leg never quite locks straight.
    let s = soft.solve(Vec2::ZERO, Vec2::new(100.0, 0.0), Bend::Clockwise);
    assert!(s.end.length() <= 2.0);
    assert!(!s.reached);
}

#[test]
fn soft_reach_is_exact_away_from_full_extension() {
    let c = chain(1.0, 1.0).with_softness(0.2).unwrap();
    let target = Vec2::new(1.0, 0.5); // ~1.12 away, well inside 2 − 0.2
    let s = c.solve(Vec2::ZERO, target, Bend::Clockwise);
    assert!(s.reached);
    assert!(s.error(target) < 1e-5);
}
