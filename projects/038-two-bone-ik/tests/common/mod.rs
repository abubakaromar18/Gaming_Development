#![allow(dead_code)] // each test binary uses a different subset

use two_bone_ik::core::{Ground, WalkEvent, Walker};

/// Runs `seconds` of constant throttle in steps of `dt`, collecting events
/// and calling `inspect` after every step.
pub fn run(
    walker: &mut Walker,
    ground: &dyn Ground,
    seconds: f32,
    dt: f32,
    throttle: f32,
    mut inspect: impl FnMut(&Walker),
) -> Vec<WalkEvent> {
    let mut events = Vec::new();
    let steps = (seconds / dt).round() as usize;
    for _ in 0..steps {
        events.extend(walker.step(dt, throttle, ground));
        inspect(walker);
    }
    events
}

pub fn approx(a: f32, b: f32, eps: f32) -> bool {
    (a - b).abs() <= eps
}
