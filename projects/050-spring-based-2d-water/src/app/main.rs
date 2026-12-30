//! macroquad shell: owns the window, the clock, the mouse and keyboard, and
//! feeds them into the pure `spring_water::core::Pool` at a fixed rate.

mod render;

use macroquad::prelude::*;
use spring_water::core::{BodySpec, Pool, PoolConfig, PoolEvent, Vec2 as V2};

use render::{Ring, View};

/// The shell steps the pool at a fixed 120 Hz; the pool substeps further.
const STEP: f32 = 1.0 / 120.0;
/// Longest frame accepted; a window drag shouldn't fast-forward the pool.
const MAX_FRAME_SECONDS: f32 = 0.1;
/// Raindrops per second while rain is on.
const RAIN_RATE: f32 = 60.0;
/// Downward speed of a click, units/s.
const POKE_SPEED: f32 = 700.0;
const POKE_RADIUS: f32 = 30.0;
/// Height above the floor where the visible sky ends.
pub const SKY_HEIGHT: f32 = 460.0;

fn window_conf() -> Conf {
    Conf {
        window_title: "Spring-Based 2D Water".to_owned(),
        window_width: 1100,
        window_height: 620,
        window_resizable: true,
        ..Default::default()
    }
}

/// `--seed N` makes spray and rain reproducible; otherwise the clock picks
/// one. This is the only place the wall clock feeds randomness.
fn seed_from_args() -> Result<Option<u64>, String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.as_slice() {
        [] => Ok(None),
        [flag, value] if flag == "--seed" => value
            .parse::<u64>()
            .map(Some)
            .map_err(|e| format!("--seed expects an unsigned integer: {e}")),
        _ => Err("usage: spring-water [--seed N]".to_owned()),
    }
}

fn clock_seed() -> u64 {
    (miniquad::date::now() * 1_000_000.0) as u64
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Preset {
    Calm,
    Choppy,
    Syrup,
}

impl Preset {
    fn config(self) -> PoolConfig {
        match self {
            Preset::Calm => PoolConfig::calm(),
            Preset::Choppy => PoolConfig::choppy(),
            Preset::Syrup => PoolConfig::syrup(),
        }
    }

    fn next(self) -> Preset {
        match self {
            Preset::Calm => Preset::Choppy,
            Preset::Choppy => Preset::Syrup,
            Preset::Syrup => Preset::Calm,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Preset::Calm => "calm",
            Preset::Choppy => "choppy",
            Preset::Syrup => "syrup",
        }
    }
}

/// What a right click drops.
pub struct Prop {
    pub name: &'static str,
    pub spec: BodySpec,
}

pub const PROPS: [Prop; 5] = [
    Prop {
        name: "crate",
        spec: BodySpec {
            width: 50.0,
            height: 36.0,
            density: 0.5,
        },
    },
    Prop {
        name: "raft",
        spec: BodySpec {
            width: 96.0,
            height: 18.0,
            density: 0.25,
        },
    },
    Prop {
        name: "plank",
        spec: BodySpec {
            width: 18.0,
            height: 84.0,
            density: 0.55,
        },
    },
    Prop {
        name: "barrel",
        spec: BodySpec {
            width: 34.0,
            height: 44.0,
            density: 0.85,
        },
    },
    Prop {
        name: "anvil",
        spec: BodySpec {
            width: 42.0,
            height: 28.0,
            density: 3.0,
        },
    },
];

pub struct App {
    pub pool: Pool,
    pub preset: Preset,
    pub prop: usize,
    pub raining: bool,
    pub debug: bool,
    pub rings: Vec<Ring>,
    /// Status line for the last refused action, such as a full pool.
    pub notice: Option<String>,
    seed: u64,
    rain_owed: f32,
    accumulator: f32,
}

impl App {
    fn new(seed: u64) -> App {
        let preset = Preset::Calm;
        App {
            pool: Pool::new(preset.config(), seed).expect("preset tuning is valid"),
            preset,
            prop: 0,
            raining: false,
            debug: false,
            rings: Vec::new(),
            notice: None,
            seed,
            rain_owed: 0.0,
            accumulator: 0.0,
        }
    }

    fn rebuild(&mut self) {
        self.pool = Pool::new(self.preset.config(), self.seed).expect("preset tuning is valid");
        self.rings.clear();
        self.notice = None;
    }

    fn handle_input(&mut self, view: &View) {
        if is_key_pressed(KeyCode::P) {
            self.preset = self.preset.next();
            self.rebuild();
        }
        if is_key_pressed(KeyCode::R) {
            self.seed = clock_seed();
            self.rebuild();
        }
        if is_key_pressed(KeyCode::C) {
            self.pool.clear_bodies();
            self.notice = None;
        }
        if is_key_pressed(KeyCode::Space) {
            self.raining = !self.raining;
        }
        if is_key_pressed(KeyCode::D) {
            self.debug = !self.debug;
        }
        let number_keys = [
            KeyCode::Key1,
            KeyCode::Key2,
            KeyCode::Key3,
            KeyCode::Key4,
            KeyCode::Key5,
        ];
        for (i, key) in number_keys.iter().enumerate() {
            if is_key_pressed(*key) {
                self.prop = i;
            }
        }

        let mouse = view.to_world(mouse_position().into());
        let inside = mouse.x >= 0.0 && mouse.x <= self.pool.water().width();
        if !inside {
            return;
        }
        if is_mouse_button_pressed(MouseButton::Left) {
            let lift = is_key_down(KeyCode::LeftShift) || is_key_down(KeyCode::RightShift);
            let dv = if lift { POKE_SPEED } else { -POKE_SPEED };
            if let Some(event) = self.pool.disturb(mouse.x, dv, POKE_RADIUS) {
                self.on_event(event);
            }
        }
        if is_mouse_button_pressed(MouseButton::Right) {
            let spec = PROPS[self.prop].spec;
            let y = mouse.y.clamp(spec.height, SKY_HEIGHT - spec.height);
            match self.pool.add_body(spec, V2::new(mouse.x, y), 0.0) {
                Ok(_) => self.notice = None,
                Err(e) => self.notice = Some(e.to_string()),
            }
        }
    }

    fn on_event(&mut self, event: PoolEvent) {
        let PoolEvent::Splash { x, speed, .. } = event;
        let y = spring_water::core::Surface::height_at(self.pool.water(), x);
        self.rings.push(Ring::new(V2::new(x, y), speed));
    }

    fn tick(&mut self, dt: f32) {
        if self.raining {
            self.rain_owed += RAIN_RATE * dt;
            while self.rain_owed >= 1.0 {
                self.pool.rain(SKY_HEIGHT, 280.0, 420.0);
                self.rain_owed -= 1.0;
            }
        }
        for event in self.pool.step(dt) {
            self.on_event(event);
        }
        self.rings.iter_mut().for_each(|r| r.tick(dt));
        self.rings.retain(Ring::alive);
    }

    fn frame(&mut self, frame_dt: f32) {
        let view = View::fit(self.pool.water().width(), SKY_HEIGHT);
        self.handle_input(&view);
        self.accumulator += frame_dt.min(MAX_FRAME_SECONDS);
        while self.accumulator >= STEP {
            self.tick(STEP);
            self.accumulator -= STEP;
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
    let mut app = App::new(seed);
    loop {
        app.frame(get_frame_time());
        render::draw(&app);
        next_frame().await;
    }
}
