//! Drawing. Everything is meshes, lines, circles and triangles: no textures.
//!
//! The core is y-up with the floor at 0; the screen is y-down.
//! [`View::to_screen`] and [`View::to_world`] are the only places that flip
//! happens.

use macroquad::prelude::*;
use spring_water::core::{Body, Surface, Vec2 as V2, WaterSurface};

use crate::{App, PROPS};

const SKY_TOP: Color = Color::new(0.08, 0.09, 0.15, 1.0);
const SKY_BOTTOM: Color = Color::new(0.20, 0.22, 0.32, 1.0);
const WATER_TOP: Color = Color::new(0.22, 0.58, 0.78, 0.72);
const WATER_DEEP: Color = Color::new(0.04, 0.12, 0.28, 0.9);
const FOAM: Color = Color::new(0.85, 0.95, 1.0, 1.0);
const TILE: Color = Color::new(0.30, 0.33, 0.38, 1.0);
const SPRAY: Color = Color::new(0.78, 0.92, 1.0, 0.9);
const TEXT: Color = Color::new(0.88, 0.90, 0.95, 1.0);
const DIM: Color = Color::new(0.58, 0.62, 0.70, 1.0);
const WARN: Color = Color::new(0.95, 0.55, 0.40, 1.0);
const DEBUG_UP: Color = Color::new(0.95, 0.55, 0.35, 0.8);
const DEBUG_DOWN: Color = Color::new(0.40, 0.85, 0.95, 0.8);

const MARGIN: f32 = 24.0;
const HUD_HEIGHT: f32 = 64.0;
/// Column speed at which foam is fully opaque.
const FOAM_SPEED: f32 = 120.0;

/// Maps the pool into the window, preserving aspect ratio.
pub struct View {
    scale: f32,
    origin: Vec2,
}

impl View {
    pub fn fit(world_width: f32, world_height: f32) -> View {
        let w = screen_width() - 2.0 * MARGIN;
        let h = screen_height() - 2.0 * MARGIN - HUD_HEIGHT;
        let scale = (w / world_width).min(h / world_height).max(0.05);
        let used = world_width * scale;
        View {
            scale,
            origin: vec2((screen_width() - used) * 0.5, screen_height() - MARGIN),
        }
    }

    pub fn to_screen(&self, p: V2) -> Vec2 {
        vec2(
            self.origin.x + p.x * self.scale,
            self.origin.y - p.y * self.scale,
        )
    }

    pub fn to_world(&self, s: Vec2) -> V2 {
        V2::new(
            (s.x - self.origin.x) / self.scale,
            (self.origin.y - s.y) / self.scale,
        )
    }
}

/// An expanding ring where something splashed. Purely cosmetic, so it
/// lives in the shell and runs on the shell's clock.
pub struct Ring {
    at: V2,
    strength: f32,
    age: f32,
}

const RING_LIFE: f32 = 0.6;

impl Ring {
    pub fn new(at: V2, speed: f32) -> Ring {
        Ring {
            at,
            strength: (speed / 800.0).clamp(0.2, 1.0),
            age: 0.0,
        }
    }

    pub fn tick(&mut self, dt: f32) {
        self.age += dt;
    }

    pub fn alive(&self) -> bool {
        self.age < RING_LIFE
    }
}

fn mix(a: Color, b: Color, t: f32) -> Color {
    Color::new(
        a.r + (b.r - a.r) * t,
        a.g + (b.g - a.g) * t,
        a.b + (b.b - a.b) * t,
        a.a + (b.a - a.a) * t,
    )
}

fn vertex(p: Vec2, color: Color) -> Vertex {
    Vertex::new(p.x, p.y, 0.0, 0.0, 0.0, color)
}

/// Vertical gradient quad.
fn gradient_rect(top_left: Vec2, size: Vec2, top: Color, bottom: Color) {
    let mesh = Mesh {
        vertices: vec![
            vertex(top_left, top),
            vertex(top_left + vec2(size.x, 0.0), top),
            vertex(top_left + size, bottom),
            vertex(top_left + vec2(0.0, size.y), bottom),
        ],
        indices: vec![0, 1, 2, 0, 2, 3],
        texture: None,
    };
    draw_mesh(&mesh);
}

/// The water body as one triangle strip: two vertices per column, surface
/// and floor, with the colour fading to deep blue toward the floor.
fn draw_water(view: &View, water: &WaterSurface) {
    let n = water.columns();
    let mut vertices = Vec::with_capacity(n * 2);
    let mut indices = Vec::with_capacity((n - 1) * 6);
    for i in 0..n {
        let x = water.column_x(i);
        let top = view.to_screen(V2::new(x, water.height(i)));
        let bottom = view.to_screen(V2::new(x, 0.0));
        vertices.push(vertex(top, WATER_TOP));
        vertices.push(vertex(bottom, WATER_DEEP));
    }
    for i in 0..(n - 1) as u16 {
        let (a, b, c, d) = (2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 3);
        indices.extend_from_slice(&[a, b, c, b, d, c]);
    }
    draw_mesh(&Mesh {
        vertices,
        indices,
        texture: None,
    });

    // Surface line, whitening into foam where the columns move fast.
    let velocities = water.velocities();
    for i in 0..n - 1 {
        let a = view.to_screen(V2::new(water.column_x(i), water.height(i)));
        let b = view.to_screen(V2::new(water.column_x(i + 1), water.height(i + 1)));
        let speed = 0.5 * (velocities[i].abs() + velocities[i + 1].abs());
        let foam = (speed / FOAM_SPEED).clamp(0.0, 1.0);
        let color = mix(WATER_TOP, FOAM, 0.35 + 0.65 * foam);
        draw_line(a.x, a.y, b.x, b.y, 1.5 + 1.5 * foam, color);
    }
}

fn body_color(density: f32) -> Color {
    // Light woods are pale, dense props are dark iron.
    let t = (density / 1.5).clamp(0.0, 1.0);
    mix(
        Color::new(0.92, 0.72, 0.42, 1.0),
        Color::new(0.30, 0.31, 0.36, 1.0),
        t,
    )
}

fn draw_body(view: &View, body: &Body) {
    let c = body.corners().map(|p| view.to_screen(p));
    let fill = body_color(body.spec().density);
    draw_triangle(c[0], c[1], c[2], fill);
    draw_triangle(c[0], c[2], c[3], fill);
    let edge = mix(fill, BLACK, 0.45);
    for i in 0..4 {
        let (a, b) = (c[i], c[(i + 1) % 4]);
        draw_line(a.x, a.y, b.x, b.y, 2.0, edge);
    }
    // Crate bracing: one diagonal, so rotation is easy to read.
    draw_line(c[0].x, c[0].y, c[2].x, c[2].y, 1.5, edge);
}

fn draw_debug(view: &View, app: &App) {
    let water = app.pool.water();
    let rest = water.rest_height();
    for (i, v) in water.velocities().iter().enumerate() {
        let x = water.column_x(i);
        let a = view.to_screen(V2::new(x, rest));
        let b = view.to_screen(V2::new(x, water.height(i)));
        let color = if *v >= 0.0 { DEBUG_UP } else { DEBUG_DOWN };
        draw_line(a.x, a.y, b.x, b.y, 1.0, color);
    }
    let rest_l = view.to_screen(V2::new(0.0, rest));
    let rest_r = view.to_screen(V2::new(water.width(), rest));
    draw_line(rest_l.x, rest_l.y, rest_r.x, rest_r.y, 1.0, DIM);

    let fluid = &app.pool.config().fluid;
    let mut cells = Vec::new();
    for body in app.pool.bodies() {
        body.sample_submerged(water, fluid.sample_cols, fluid.sample_rows, &mut cells);
        let full =
            body.spec().width * body.spec().height / (fluid.sample_cols * fluid.sample_rows) as f32;
        for cell in &cells {
            let p = view.to_screen(cell.pos);
            let wet = cell.wet_area / full;
            draw_circle(p.x, p.y, 2.5, Color::new(0.4, 0.9, 1.0, 0.3 + 0.7 * wet));
        }
        let centre = view.to_screen(body.pos);
        draw_circle(centre.x, centre.y, 3.0, WARN);
    }
}

fn draw_hud(app: &App) {
    let water = app.pool.water();
    let line1 = format!(
        "water {}   right-click drops: {} (1-5)   bodies {}/{}   spray {}   rain {}",
        app.preset.name(),
        PROPS[app.prop].name,
        app.pool.bodies().len(),
        app.pool.config().max_bodies,
        app.pool.droplets().len(),
        if app.raining { "on" } else { "off" },
    );
    let line2 = format!(
        "wave energy {:>9.0}   peak {:>5.1}   {} fps",
        water.energy(),
        water.max_amplitude(),
        get_fps()
    );
    draw_text(&line1, MARGIN, 26.0, 20.0, TEXT);
    draw_text(&line2, MARGIN, 46.0, 18.0, DIM);
    let help = "click splash (shift: lift)   P preset   Space rain   D debug   C clear   R reseed";
    draw_text(help, MARGIN, 64.0, 16.0, DIM);
    if let Some(notice) = &app.notice {
        draw_text(notice, screen_width() * 0.55, 46.0, 18.0, WARN);
    }
}

pub fn draw(app: &App) {
    let view = View::fit(app.pool.water().width(), crate::SKY_HEIGHT);
    let water = app.pool.water();

    gradient_rect(
        Vec2::ZERO,
        vec2(screen_width(), screen_height()),
        SKY_TOP,
        SKY_BOTTOM,
    );

    // Pool basin: tiled floor and walls just outside the water.
    let bl = view.to_screen(V2::new(0.0, 0.0));
    let tr = view.to_screen(V2::new(water.width(), water.rest_height() + 40.0));
    let wall = 8.0;
    draw_rectangle(bl.x - wall, tr.y, wall, bl.y - tr.y + wall, TILE);
    draw_rectangle(tr.x, tr.y, wall, bl.y - tr.y + wall, TILE);
    draw_rectangle(bl.x - wall, bl.y, tr.x - bl.x + 2.0 * wall, wall, TILE);

    // Bodies first, so the translucent water tints their submerged parts.
    for body in app.pool.bodies() {
        draw_body(&view, body);
    }
    draw_water(&view, water);

    for d in app.pool.droplets() {
        let p = view.to_screen(d.pos);
        draw_circle(p.x, p.y, (d.radius * view.scale).max(1.0), SPRAY);
    }
    for ring in &app.rings {
        let t = ring.age / RING_LIFE;
        let p = view.to_screen(V2::new(ring.at.x, water.height_at(ring.at.x)));
        let r = (10.0 + 50.0 * t) * ring.strength * view.scale.max(0.5);
        draw_circle_lines(p.x, p.y, r, 2.0, Color::new(1.0, 1.0, 1.0, 0.6 * (1.0 - t)));
    }
    if app.debug {
        draw_debug(&view, app);
    }
    draw_hud(app);
}
