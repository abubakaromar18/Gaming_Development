//! macroquad shell: owns the window, the clock, the keyboard and mouse, and
//! feeds them into the pure `two_bone_ik::core` at a fixed rate.
//!
//! Two scenes share the window:
//! * **Walk**: a procedural walker crossing seeded terrain, with foot
//!   placement you can switch off to see what it fixes.
//! * **Reach**: a single two-bone arm chasing the mouse, showing the
//!   reachable annulus, the soft-reach zone and the bend choice.

mod render;

use macroquad::prelude::*;
use two_bone_ik::core::{Bend, Terrain, TwoBoneChain, WalkEvent, Walker, WalkerConfig};

use render::{Camera, Dust};

/// The simulation runs at a fixed 120 Hz regardless of display refresh.
const STEP: f32 = 1.0 / 120.0;
/// Longest frame accepted; a window drag shouldn't fast-forward the walk.
const MAX_FRAME_SECONDS: f32 = 0.1;
/// Soft-reach settings the Reach scene cycles through, as a fraction of
/// the arm's full length.
const SOFTNESS_STEPS: [f32; 4] = [0.0, 0.05, 0.1, 0.2];
const ARM_UPPER: f32 = 170.0;
const ARM_LOWER: f32 = 140.0;

fn window_conf() -> Conf {
    Conf {
        window_title: "Two-Bone IK".to_owned(),
        window_width: 1100,
        window_height: 640,
        window_resizable: true,
        ..Default::default()
    }
}

/// `--seed N` makes the terrain reproducible; otherwise the clock picks
/// one. This is the only place the wall clock feeds randomness.
fn seed_from_args() -> Result<Option<u64>, String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.as_slice() {
        [] => Ok(None),
        [flag, value] if flag == "--seed" => value
            .parse::<u64>()
            .map(Some)
            .map_err(|e| format!("--seed expects an unsigned integer: {e}")),
        _ => Err("usage: two-bone-ik [--seed N]".to_owned()),
    }
}

fn clock_seed() -> u64 {
    (miniquad::date::now() * 1_000_000.0) as u64
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Scene {
    Walk,
    Reach,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Creature {
    Biped,
    Quadruped,
}

impl Creature {
    fn config(self) -> WalkerConfig {
        match self {
            Creature::Biped => WalkerConfig::biped(),
            Creature::Quadruped => WalkerConfig::quadruped(),
        }
    }

    fn next(self) -> Creature {
        match self {
            Creature::Biped => Creature::Quadruped,
            Creature::Quadruped => Creature::Biped,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Landscape {
    Hills,
    Stairs,
}

impl Landscape {
    fn build(self, seed: u64) -> Terrain {
        match self {
            Landscape::Hills => Terrain::hills(seed),
            Landscape::Stairs => Terrain::stairs(seed),
        }
    }

    fn next(self) -> Landscape {
        match self {
            Landscape::Hills => Landscape::Stairs,
            Landscape::Stairs => Landscape::Hills,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Landscape::Hills => "hills",
            Landscape::Stairs => "stairs",
        }
    }
}

pub struct WalkScene {
    pub walker: Walker,
    pub terrain: Terrain,
    pub creature: Creature,
    pub landscape: Landscape,
    pub camera: Camera,
    pub dust: Vec<Dust>,
    pub debug: bool,
    pub throttle: f32,
}

impl WalkScene {
    fn new(
        seed: u64,
        creature: Creature,
        landscape: Landscape,
        foot_placement: bool,
        debug: bool,
    ) -> WalkScene {
        let terrain = landscape.build(seed);
        let mut walker =
            Walker::new(creature.config(), 0.0, &terrain).expect("preset tuning is valid");
        walker.set_foot_placement(foot_placement);
        let camera = Camera::looking_at(walker.pelvis());
        WalkScene {
            walker,
            terrain,
            creature,
            landscape,
            camera,
            dust: Vec::new(),
            debug,
            throttle: 0.0,
        }
    }

    fn rebuild(&self, seed: u64, creature: Creature, landscape: Landscape) -> WalkScene {
        WalkScene::new(
            seed,
            creature,
            landscape,
            self.walker.foot_placement(),
            self.debug,
        )
    }

    fn handle_keys(&mut self) {
        if is_key_pressed(KeyCode::F) {
            let on = !self.walker.foot_placement();
            self.walker.set_foot_placement(on);
        }
        if is_key_pressed(KeyCode::G) {
            self.debug = !self.debug;
        }
        if is_key_pressed(KeyCode::C) {
            *self = self.rebuild(self.terrain.seed(), self.creature.next(), self.landscape);
        }
        if is_key_pressed(KeyCode::T) {
            *self = self.rebuild(self.terrain.seed(), self.creature, self.landscape.next());
        }
        if is_key_pressed(KeyCode::R) {
            *self = self.rebuild(clock_seed(), self.creature, self.landscape);
        }
        let left = is_key_down(KeyCode::A) || is_key_down(KeyCode::Left);
        let right = is_key_down(KeyCode::D) || is_key_down(KeyCode::Right);
        let slow = is_key_down(KeyCode::LeftShift) || is_key_down(KeyCode::RightShift);
        let dir = right as i32 as f32 - left as i32 as f32;
        self.throttle = dir * if slow { 0.4 } else { 1.0 };
    }

    fn tick(&mut self, dt: f32) {
        for event in self.walker.step(dt, self.throttle, &self.terrain) {
            if let WalkEvent::FootPlanted { at, .. } = event {
                self.dust.push(Dust::at(at, self.walker.velocity()));
            }
        }
        self.dust.iter_mut().for_each(|d| d.tick(dt));
        self.dust.retain(Dust::alive);
        self.camera.follow(self.walker.pelvis(), dt);
    }
}

pub struct ReachScene {
    pub softness_index: usize,
    pub bend: Bend,
}

impl ReachScene {
    pub fn chain(&self) -> TwoBoneChain {
        let chain = TwoBoneChain::new(ARM_UPPER, ARM_LOWER).expect("arm lengths are valid");
        chain
            .with_softness(SOFTNESS_STEPS[self.softness_index] * chain.max_reach())
            .expect("softness presets are within the chain's span")
    }

    fn handle_keys(&mut self) {
        if is_key_pressed(KeyCode::B) {
            self.bend = self.bend.flipped();
        }
        if is_key_pressed(KeyCode::S) {
            self.softness_index = (self.softness_index + 1) % SOFTNESS_STEPS.len();
        }
    }
}

struct App {
    scene: Scene,
    walk: WalkScene,
    reach: ReachScene,
    accumulator: f32,
}

impl App {
    fn frame(&mut self, frame_dt: f32) {
        if is_key_pressed(KeyCode::Tab) {
            self.scene = match self.scene {
                Scene::Walk => Scene::Reach,
                Scene::Reach => Scene::Walk,
            };
        }
        match self.scene {
            Scene::Walk => {
                self.walk.handle_keys();
                self.accumulator += frame_dt.min(MAX_FRAME_SECONDS);
                while self.accumulator >= STEP {
                    self.walk.tick(STEP);
                    self.accumulator -= STEP;
                }
            }
            Scene::Reach => self.reach.handle_keys(),
        }
    }

    fn draw(&self) {
        match self.scene {
            Scene::Walk => render::draw_walk(&self.walk),
            Scene::Reach => render::draw_reach(&self.reach, mouse_position().into()),
        }
    }
}

#[macroquad::main(window_conf)]
async fn main() {
    let seed = match seed_from_args() {
        Ok(seed) => seed.unwrap_or_else(clock_seed),
        Err(msg) => {
            eprintln!("{msg}");
            std::process::exit(2);
        }
    };
    let mut app = App {
        scene: Scene::Walk,
        walk: WalkScene::new(seed, Creature::Biped, Landscape::Hills, true, false),
        reach: ReachScene {
            softness_index: 1,
            bend: Bend::Clockwise,
        },
        accumulator: 0.0,
    };
    loop {
        app.frame(get_frame_time());
        app.draw();
        next_frame().await;
    }
}
