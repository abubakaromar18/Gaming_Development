//! Drawing. Everything is lines, circles and triangles: no textures.
//!
//! The core is y-up; the screen is y-down. [`Camera::to_screen`] is the
//! only place that flip happens.

use macroquad::prelude::*;
use two_bone_ik::core::{FootPhase, Ground, IkSolution, LegState, Vec2 as V2};

use crate::{Creature, ReachScene, WalkScene};

const SKY: Color = Color::new(0.09, 0.10, 0.14, 1.0);
const GROUND_FILL: Color = Color::new(0.16, 0.19, 0.17, 1.0);
const GROUND_EDGE: Color = Color::new(0.45, 0.62, 0.42, 1.0);
const BONE_NEAR: Color = Color::new(0.93, 0.85, 0.70, 1.0);
const BONE_FAR: Color = Color::new(0.55, 0.50, 0.44, 1.0);
const BODY: Color = Color::new(0.86, 0.55, 0.36, 1.0);
const TEXT: Color = Color::new(0.85, 0.87, 0.92, 1.0);
const DIM: Color = Color::new(0.55, 0.58, 0.66, 1.0);
const DEBUG: Color = Color::new(0.35, 0.75, 0.95, 0.6);
const WARN: Color = Color::new(0.95, 0.45, 0.35, 1.0);

/// Fraction of screen height where the camera's focus sits.
const HORIZON: f32 = 0.62;
/// Camera catch-up rate, 1/s. Cosmetic, so it lives in the shell.
const CAMERA_RATE: f32 = 4.0;

pub struct Camera {
    focus: V2,
}

impl Camera {
    pub fn looking_at(p: V2) -> Camera {
        Camera { focus: p }
    }

    pub fn follow(&mut self, p: V2, dt: f32) {
        let k = 1.0 - (-CAMERA_RATE * dt).exp();
        self.focus = self.focus.lerp(p, k);
    }

    pub fn to_screen(&self, p: V2) -> Vec2 {
        vec2(
            p.x - self.focus.x + screen_width() * 0.5,
            screen_height() * HORIZON - (p.y - self.focus.y),
        )
    }

    /// World x at the left edge of the screen.
    fn left(&self) -> f32 {
        self.focus.x - screen_width() * 0.5
    }
}

/// A puff where a foot lands.
pub struct Dust {
    at: V2,
    drift: f32,
    age: f32,
}

const DUST_LIFE: f32 = 0.45;

impl Dust {
    pub fn at(at: V2, velocity: f32) -> Dust {
        Dust {
            at,
            drift: velocity * 0.15,
            age: 0.0,
        }
    }

    pub fn tick(&mut self, dt: f32) {
        self.age += dt;
    }

    pub fn alive(&self) -> bool {
        self.age < DUST_LIFE
    }

    fn draw(&self, cam: &Camera) {
        let t = self.age / DUST_LIFE;
        let alpha = 0.5 * (1.0 - t);
        for side in [-1.0, 1.0] {
            let p = self.at + V2::new(side * 16.0 * t + self.drift * t, 6.0 * t);
            let s = cam.to_screen(p);
            draw_circle(s.x, s.y, 2.0 + 4.0 * t, Color::new(0.8, 0.78, 0.7, alpha));
        }
    }
}

fn line(cam: &Camera, a: V2, b: V2, thickness: f32, color: Color) {
    let (a, b) = (cam.to_screen(a), cam.to_screen(b));
    draw_line(a.x, a.y, b.x, b.y, thickness, color);
}

fn dot(cam: &Camera, p: V2, r: f32, color: Color) {
    let s = cam.to_screen(p);
    draw_circle(s.x, s.y, r, color);
}

fn draw_terrain(scene: &WalkScene) {
    let cam = &scene.camera;
    let left = cam.left() - 8.0;
    let columns = (screen_width() / 4.0) as usize + 4;
    let bottom = screen_height();
    let mut prev: Option<Vec2> = None;
    for c in 0..=columns {
        let x = left + c as f32 * 4.0;
        let s = cam.to_screen(V2::new(x, scene.terrain.height(x)));
        if let Some(p) = prev {
            draw_triangle(p, s, vec2(s.x, bottom), GROUND_FILL);
            draw_triangle(p, vec2(s.x, bottom), vec2(p.x, bottom), GROUND_FILL);
            draw_line(p.x, p.y, s.x, s.y, 2.0, GROUND_EDGE);
        }
        prev = Some(s);
    }
}

fn draw_leg(cam: &Camera, leg: &LegState, facing: f32, color: Color, width: f32) {
    let p = &leg.pose;
    line(cam, p.root, p.joint, width, color);
    line(cam, p.joint, p.end, width * 0.8, color);
    dot(cam, p.joint, width * 0.55, color);
    // The foot lies along the ground tangent (the normal turned a quarter
    // clockwise), toes pointing the way the walker faces.
    let tangent = V2::new(leg.normal.y, -leg.normal.x) * facing;
    line(
        cam,
        p.end - tangent * 6.0,
        p.end + tangent * 14.0,
        width * 0.7,
        color,
    );
}

fn draw_debug(scene: &WalkScene) {
    let cam = &scene.camera;
    let w = &scene.walker;
    for (i, leg) in w.legs().iter().enumerate() {
        let hip = cam.to_screen(w.hip(i));
        draw_circle_lines(hip.x, hip.y, w.chains()[i].max_reach(), 1.0, DEBUG);
        let nx = w.neutral_x(i);
        let n = cam.to_screen(V2::new(nx, scene.terrain.height(nx)));
        draw_line(n.x, n.y - 6.0, n.x, n.y + 6.0, 1.5, DEBUG);
        line(cam, leg.foot, leg.foot + leg.normal * 22.0, 1.0, DEBUG);
        if let FootPhase::Swing { to, .. } = leg.phase {
            let t = cam.to_screen(to);
            draw_line(t.x - 5.0, t.y - 5.0, t.x + 5.0, t.y + 5.0, 2.0, DEBUG);
            draw_line(t.x - 5.0, t.y + 5.0, t.x + 5.0, t.y - 5.0, 2.0, DEBUG);
        }
        if !leg.pose.reached {
            dot(cam, leg.foot, 3.0, WARN);
        }
    }
}

fn draw_body(scene: &WalkScene) {
    let cam = &scene.camera;
    let w = &scene.walker;
    let pelvis = w.pelvis();
    match scene.creature {
        Creature::Biped => {
            let lean = w.velocity() / w.config().max_speed * 10.0;
            let neck = pelvis + V2::new(lean, 70.0);
            line(cam, pelvis, neck, 12.0, BODY);
            dot(cam, neck + V2::new(lean * 0.3, 20.0), 15.0, BODY);
            dot(cam, pelvis, 8.0, BODY);
        }
        Creature::Quadruped => {
            let back = w.hip(0);
            let front = w.hip(w.legs().len() - 1);
            line(cam, back, front, 22.0, BODY);
            dot(cam, back, 11.0, BODY);
            dot(cam, front, 11.0, BODY);
            let head = front + V2::new(w.facing() * 26.0, 14.0);
            line(cam, front, head, 9.0, BODY);
            dot(cam, head, 10.0, BODY);
        }
    }
}

pub fn draw_walk(scene: &WalkScene) {
    clear_background(SKY);
    draw_terrain(scene);
    let cam = &scene.camera;
    let legs = scene.walker.legs();
    // Odd legs are the far side: draw them first and dimmer.
    for leg in legs.iter().skip(1).step_by(2) {
        draw_leg(cam, leg, scene.walker.facing(), BONE_FAR, 8.0);
    }
    draw_body(scene);
    for leg in legs.iter().step_by(2) {
        draw_leg(cam, leg, scene.walker.facing(), BONE_NEAR, 9.0);
    }
    scene.dust.iter().for_each(|d| d.draw(cam));
    if scene.debug {
        draw_debug(scene);
    }

    let w = &scene.walker;
    let status = if w.foot_placement() {
        "ON"
    } else {
        "OFF (flat-ground animation)"
    };
    draw_text(
        format!("Foot placement: {status}"),
        16.0,
        28.0,
        26.0,
        if w.foot_placement() { TEXT } else { WARN },
    );
    draw_text(
        format!(
            "speed {:>4.0}   terrain {} (seed {})   steps in air {}",
            w.velocity().abs(),
            scene.landscape.name(),
            scene.terrain.seed(),
            legs.iter().filter(|l| !l.is_planted()).count(),
        ),
        16.0,
        52.0,
        20.0,
        DIM,
    );
    draw_text(
        "A/D or arrows walk (Shift slow)   F foot placement   C creature   T terrain   R reseed   G debug   Tab reach demo",
        16.0,
        screen_height() - 16.0,
        18.0,
        DIM,
    );
}

pub fn draw_reach(scene: &ReachScene, mouse: Vec2) {
    clear_background(SKY);
    let chain = scene.chain();
    let origin = vec2(screen_width() * 0.5, screen_height() * 0.5);
    // Screen → y-up world space centred on the shoulder.
    let to_world = |s: Vec2| V2::new(s.x - origin.x, origin.y - s.y);
    let to_screen = |p: V2| vec2(origin.x + p.x, origin.y - p.y);

    // The reachable annulus, and the band where soft IK takes over.
    let (min, max, soft) = (chain.min_reach(), chain.max_reach(), chain.softness());
    draw_circle_lines(origin.x, origin.y, max, 1.5, DEBUG);
    draw_circle_lines(origin.x, origin.y, min, 1.5, DEBUG);
    if soft > 0.0 {
        draw_circle_lines(
            origin.x,
            origin.y,
            max - soft,
            1.0,
            Color::new(0.95, 0.8, 0.3, 0.5),
        );
    }

    let target = to_world(mouse);
    let s: IkSolution = chain.solve(V2::ZERO, target, scene.bend);
    let (root, joint, end) = (to_screen(s.root), to_screen(s.joint), to_screen(s.end));
    let tgt = to_screen(target);
    if !s.reached {
        draw_line(end.x, end.y, tgt.x, tgt.y, 1.0, WARN);
    }
    draw_line(root.x, root.y, joint.x, joint.y, 14.0, BONE_NEAR);
    draw_line(joint.x, joint.y, end.x, end.y, 11.0, BONE_NEAR);
    draw_circle(root.x, root.y, 10.0, BODY);
    draw_circle(joint.x, joint.y, 8.0, BODY);
    draw_circle(end.x, end.y, 6.0, BODY);
    let cross = if s.reached { GROUND_EDGE } else { WARN };
    draw_line(tgt.x - 9.0, tgt.y, tgt.x + 9.0, tgt.y, 2.0, cross);
    draw_line(tgt.x, tgt.y - 9.0, tgt.x, tgt.y + 9.0, 2.0, cross);

    draw_text("Reach: analytic two-bone IK", 16.0, 28.0, 26.0, TEXT);
    let lines = [
        format!("bend {:?}   soft zone {:.0} units", scene.bend, soft),
        format!(
            "upper {:6.1}°   lower {:6.1}°   elbow bend {:5.1}°",
            s.upper_angle.to_degrees(),
            s.lower_angle.to_degrees(),
            s.joint_bend.to_degrees()
        ),
        format!(
            "target {:.1} away   {}",
            target.length(),
            if s.reached {
                "reached".to_owned()
            } else {
                format!("short by {:.1}", s.error(target))
            }
        ),
    ];
    for (i, l) in lines.iter().enumerate() {
        draw_text(l, 16.0, 54.0 + 22.0 * i as f32, 20.0, DIM);
    }
    draw_text(
        "move the mouse   B flip bend   S cycle soft reach   Tab walk demo",
        16.0,
        screen_height() - 16.0,
        18.0,
        DIM,
    );
}
