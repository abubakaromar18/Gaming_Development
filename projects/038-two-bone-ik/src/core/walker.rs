//! Procedural walking: foot placement driven by two-bone IK.
//!
//! Nothing here is keyframed. Each frame the walker
//!
//! 1. moves its pelvis horizontally at its current speed;
//! 2. advances swinging feet along an arc toward a landing spot that is
//!    re-predicted every frame, so acceleration and turning are absorbed;
//! 3. lifts any planted foot that has drifted too far from its neutral
//!    spot, unless a leg it is exclusive with is already in the air;
//! 4. sets the pelvis height from the ground under the hips, eases it down
//!    toward landing spots that would be out of reach, and clamps it so
//!    every planted foot stays reachable (this is what makes the body
//!    crouch into a dip instead of over-stretching a leg);
//! 5. solves every leg with [`TwoBoneChain::solve`], picking the knee side
//!    with a pole placed in front of (or behind) the leg.
//!
//! A planted foot never moves in world space, so there is no foot sliding
//! by construction. Turning foot placement off swaps the real ground for a
//! plane that rides with the pelvis, which is how canned flat-ground
//! animation behaves on slopes: feet sink in and hover.

use super::config::{ConfigError, WalkerConfig};
use super::ground::{FlatGround, Ground};
use super::math::{move_towards, smoothing_factor, smoothstep, Vec2};
use super::two_bone::{Bend, IkSolution, TwoBoneChain};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum FootPhase {
    Planted,
    Swing {
        from: Vec2,
        /// Landing spot, re-predicted each frame.
        to: Vec2,
        elapsed: f32,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub struct LegState {
    pub foot: Vec2,
    /// Ground normal the foot is aligned to.
    pub normal: Vec2,
    pub phase: FootPhase,
    pub pose: IkSolution,
    pub bend: Bend,
}

impl LegState {
    pub fn is_planted(&self) -> bool {
        self.phase == FootPhase::Planted
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum WalkEvent {
    StepStarted { leg: usize },
    FootPlanted { leg: usize, at: Vec2 },
}

#[derive(Debug, Clone)]
pub struct Walker {
    cfg: WalkerConfig,
    chains: Vec<TwoBoneChain>,
    pelvis: Vec2,
    velocity: f32,
    facing: f32,
    legs: Vec<LegState>,
    foot_placement: bool,
}

impl Walker {
    /// Stands a walker on `ground` with its pelvis above `x`, all feet
    /// planted at their neutral spots.
    pub fn new(cfg: WalkerConfig, x: f32, ground: &dyn Ground) -> Result<Walker, ConfigError> {
        cfg.validate()?;
        let chains = cfg
            .legs
            .iter()
            .map(|leg| {
                let chain = leg.chain().expect("validated");
                chain
                    .with_softness(cfg.softness * chain.max_reach())
                    .expect("validated")
            })
            .collect();
        let placeholder = IkSolution {
            root: Vec2::ZERO,
            joint: Vec2::ZERO,
            end: Vec2::ZERO,
            upper_angle: 0.0,
            lower_angle: 0.0,
            joint_bend: 0.0,
            reached: true,
        };
        let legs = vec![
            LegState {
                foot: Vec2::ZERO,
                normal: Vec2::Y,
                phase: FootPhase::Planted,
                pose: placeholder,
                bend: Bend::CounterClockwise,
            };
            cfg.legs.len()
        ];
        let mut walker = Walker {
            cfg,
            chains,
            pelvis: Vec2::new(x, 0.0),
            velocity: 0.0,
            facing: 1.0,
            legs,
            foot_placement: true,
        };
        walker.pelvis.y = walker.desired_pelvis_y(ground);
        for i in 0..walker.legs.len() {
            let fx = walker.neutral_x(i);
            walker.legs[i].foot = Vec2::new(fx, ground.height(fx));
            walker.legs[i].normal = ground.normal(fx);
        }
        walker.solve_legs();
        Ok(walker)
    }

    pub fn config(&self) -> &WalkerConfig {
        &self.cfg
    }

    pub fn chains(&self) -> &[TwoBoneChain] {
        &self.chains
    }

    pub fn pelvis(&self) -> Vec2 {
        self.pelvis
    }

    pub fn velocity(&self) -> f32 {
        self.velocity
    }

    /// `1.0` facing +x, `-1.0` facing −x.
    pub fn facing(&self) -> f32 {
        self.facing
    }

    pub fn legs(&self) -> &[LegState] {
        &self.legs
    }

    pub fn foot_placement(&self) -> bool {
        self.foot_placement
    }

    pub fn set_foot_placement(&mut self, enabled: bool) {
        self.foot_placement = enabled;
    }

    /// World position of leg `i`'s hip, with the authored offset mirrored
    /// to the facing direction.
    pub fn hip(&self, i: usize) -> Vec2 {
        let h = self.cfg.legs[i].hip;
        self.pelvis + Vec2::new(h.x * self.facing, h.y)
    }

    /// Where leg `i`'s foot would rest right now, horizontally.
    pub fn neutral_x(&self, i: usize) -> f32 {
        self.hip(i).x + self.cfg.legs[i].rest_x * self.facing
    }

    /// Predicted landing x for a step that touches down `remaining`
    /// seconds from now: where neutral will be by then, plus a lead in the
    /// direction of travel so the stance phase straddles the hip.
    fn landing_x(&self, i: usize, remaining: f32) -> f32 {
        let lead = if self.velocity.abs() > 1e-3 {
            self.velocity.signum() * self.cfg.step_threshold * self.cfg.stride_ratio
        } else {
            0.0
        };
        self.neutral_x(i) + self.velocity * remaining + lead
    }

    /// Highest the pelvis may sit while leg `i`'s hip can still reach
    /// `foot` with a slightly bent knee.
    fn reach_limit(&self, i: usize, foot: Vec2) -> f32 {
        let reach = self.chains[i].max_reach() * self.cfg.reach_margin;
        let dx = foot.x - self.hip(i).x;
        let rise = (reach * reach - dx * dx).max(0.0).sqrt();
        foot.y + rise - self.cfg.legs[i].hip.y
    }

    fn desired_pelvis_y(&self, ground: &dyn Ground) -> f32 {
        let n = self.cfg.legs.len() as f32;
        self.cfg
            .legs
            .iter()
            .enumerate()
            .map(|(i, leg)| ground.height(self.hip(i).x) + self.cfg.ride_height - leg.hip.y)
            .sum::<f32>()
            / n
    }

    /// Advances the walker by `dt` seconds. `throttle` in `[-1, 1]` is the
    /// commanded fraction of top speed; out-of-range or NaN input is
    /// clamped to the nearest valid value (NaN means stop).
    pub fn step(&mut self, dt: f32, throttle: f32, ground: &dyn Ground) -> Vec<WalkEvent> {
        let mut events = Vec::new();
        let dt = if dt.is_finite() { dt.max(0.0) } else { 0.0 };
        let throttle = if throttle.is_nan() {
            0.0
        } else {
            throttle.clamp(-1.0, 1.0)
        };

        // 1. Horizontal motion.
        let target = throttle * self.cfg.max_speed;
        self.velocity = move_towards(self.velocity, target, self.cfg.acceleration * dt);
        if throttle.abs() > 0.01 {
            self.facing = throttle.signum();
        }
        self.pelvis.x += self.velocity * dt;

        // What the feet stand on. Without foot placement they see a plane
        // fixed under the pelvis, like animation authored on flat ground
        // (using last frame's pelvis height; planted feet are re-snapped to
        // the new height after step 4).
        let plane = FlatGround {
            y: self.pelvis.y - self.cfg.ride_height,
        };
        let feet_ground: &dyn Ground = if self.foot_placement { ground } else { &plane };

        // 2. Swinging feet.
        let duration = self.cfg.step_duration;
        for i in 0..self.legs.len() {
            let FootPhase::Swing { from, elapsed, .. } = self.legs[i].phase else {
                continue;
            };
            let elapsed = elapsed + dt;
            let remaining = (duration - elapsed).max(0.0);
            let tx = self.landing_x(i, remaining);
            let to = Vec2::new(tx, feet_ground.height(tx));
            if elapsed >= duration {
                let leg = &mut self.legs[i];
                leg.foot = to;
                leg.normal = feet_ground.normal(to.x);
                leg.phase = FootPhase::Planted;
                events.push(WalkEvent::FootPlanted { leg: i, at: to });
            } else {
                let t = elapsed / duration;
                let s = smoothstep(t);
                let x = from.x + (to.x - from.x) * s;
                let arc = (std::f32::consts::PI * t).sin();
                // Ride the straight line between take-off and landing, but
                // never below the ground under the foot, plus the lift arc.
                let base = (from.y + (to.y - from.y) * s).max(feet_ground.height(x));
                let leg = &mut self.legs[i];
                leg.foot = Vec2::new(x, base + self.cfg.step_height * arc);
                leg.normal = Vec2::Y
                    .lerp(feet_ground.normal(x), 1.0 - arc)
                    .normalized_or(Vec2::Y);
                leg.phase = FootPhase::Swing { from, to, elapsed };
            }
        }

        // 3. Start new steps, most-stretched leg first.
        let stopped = self.velocity.abs() < 1.0 && throttle == 0.0;
        // At rest, feet left apart by a stop shuffle back under the body.
        let threshold = if stopped {
            self.cfg.step_threshold * 0.25
        } else {
            self.cfg.step_threshold
        };
        let mut wanting: Vec<(usize, f32)> = (0..self.legs.len())
            .filter(|&i| self.legs[i].is_planted())
            .map(|i| (i, (self.legs[i].foot.x - self.neutral_x(i)).abs()))
            .filter(|&(_, error)| error > threshold)
            .collect();
        wanting.sort_by(|a, b| b.1.total_cmp(&a.1));
        for (i, _) in wanting {
            let blocked = self.cfg.legs[i]
                .exclusive_with
                .iter()
                .any(|&other| !self.legs[other].is_planted());
            if blocked {
                continue;
            }
            let tx = self.landing_x(i, duration);
            let from = self.legs[i].foot;
            self.legs[i].phase = FootPhase::Swing {
                from,
                to: Vec2::new(tx, feet_ground.height(tx)),
                elapsed: 0.0,
            };
            events.push(WalkEvent::StepStarted { leg: i });
        }

        // 4. Pelvis height: follow the ground, ease down toward any landing
        //    spot that would be out of reach, and crouch hard if a planted
        //    foot would otherwise be.
        let mut desired = self.desired_pelvis_y(ground);
        let mut limit = f32::INFINITY;
        if self.foot_placement {
            for i in 0..self.legs.len() {
                match self.legs[i].phase {
                    FootPhase::Planted => limit = limit.min(self.reach_limit(i, self.legs[i].foot)),
                    FootPhase::Swing { to, .. } => desired = desired.min(self.reach_limit(i, to)),
                }
            }
        }
        let y =
            self.pelvis.y + (desired - self.pelvis.y) * smoothing_factor(self.cfg.pelvis_rate, dt);
        self.pelvis.y = y.min(limit);
        if !self.foot_placement {
            let plane_y = self.pelvis.y - self.cfg.ride_height;
            for leg in self.legs.iter_mut().filter(|l| l.is_planted()) {
                leg.foot.y = plane_y;
                leg.normal = Vec2::Y;
            }
        }

        // 5. Inverse kinematics.
        self.solve_legs();
        events
    }

    fn solve_legs(&mut self) {
        for i in 0..self.legs.len() {
            let hip = self.hip(i);
            let foot = self.legs[i].foot;
            let side = if self.cfg.legs[i].knee_forward {
                1.0
            } else {
                -1.0
            };
            // The pole sits a leg's length in front of (or behind) the
            // middle of the leg, so the knee always points that way no
            // matter how the leg is swung.
            let pole = hip.lerp(foot, 0.5)
                + Vec2::new(side * self.facing * self.chains[i].max_reach(), 0.0);
            let bend = Bend::toward_pole(hip, foot, pole, self.legs[i].bend);
            self.legs[i].bend = bend;
            self.legs[i].pose = self.chains[i].solve(hip, foot, bend);
        }
    }
}
