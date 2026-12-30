//! Rigid rectangular bodies that float.
//!
//! Buoyancy is Archimedes' principle evaluated numerically: the box is cut
//! into a grid of cells, each cell asks the surface how deep it is, and a
//! submerged cell is pushed up by the weight of the water it displaces,
//! `ρ·g·area`, at its own position. Summing per-cell forces gives both the
//! net lift and the righting torque, so a box tilts to follow a wave, a
//! wide crate stays upright, and a tall plank tips onto its side, all
//! without any special-case code.

use super::config::{ConfigError, FluidConfig};
use super::math::Vec2;
use super::water::Surface;

/// Velocity passes over the contacts each step.
const CONTACT_ITERATIONS: usize = 4;
/// Distance from a wall within which a corner counts as touching it.
const CONTACT_SLOP: f32 = 0.01;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct BodyId(pub u32);

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BodySpec {
    pub width: f32,
    pub height: f32,
    /// Density relative to the fluid's units. Below the fluid density it
    /// floats, with that fraction of its area under water.
    pub density: f32,
}

impl BodySpec {
    pub fn validate(&self) -> Result<(), ConfigError> {
        for (field, value) in [
            ("width", self.width),
            ("height", self.height),
            ("density", self.density),
        ] {
            if !(value.is_finite() && value > 0.0) {
                return Err(ConfigError::OutOfRange { field, value });
            }
        }
        Ok(())
    }
}

/// The pool's walls and floor, in world space (y up).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Bounds {
    pub left: f32,
    pub right: f32,
    pub floor: f32,
}

/// One buoyancy sample cell that is at least partly under water.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SubmergedCell {
    pub pos: Vec2,
    /// Cell area times the fraction of it below the surface.
    pub wet_area: f32,
    /// Vertical velocity of the body at this point, for coupling.
    pub point_vy: f32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Body {
    id: BodyId,
    spec: BodySpec,
    mass: f32,
    inertia: f32,
    pub pos: Vec2,
    pub vel: Vec2,
    /// Counter-clockwise rotation, radians.
    pub angle: f32,
    pub angular_vel: f32,
    submerged: f32,
}

impl Body {
    pub fn new(id: BodyId, spec: BodySpec, pos: Vec2, angle: f32) -> Result<Body, ConfigError> {
        spec.validate()?;
        if !pos.is_finite() || !angle.is_finite() {
            return Err(ConfigError::OutOfRange {
                field: "position/angle",
                value: f32::NAN,
            });
        }
        // Mass and moment of inertia per unit thickness of a uniform box.
        let mass = spec.density * spec.width * spec.height;
        let inertia = mass * (spec.width.powi(2) + spec.height.powi(2)) / 12.0;
        Ok(Body {
            id,
            spec,
            mass,
            inertia,
            pos,
            vel: Vec2::ZERO,
            angle,
            angular_vel: 0.0,
            submerged: 0.0,
        })
    }

    pub fn id(&self) -> BodyId {
        self.id
    }

    pub fn spec(&self) -> &BodySpec {
        &self.spec
    }

    pub fn mass(&self) -> f32 {
        self.mass
    }

    /// Fraction of the body's area that was under water at the last step.
    pub fn submerged_fraction(&self) -> f32 {
        self.submerged
    }

    fn to_world(&self, local: Vec2) -> Vec2 {
        let (s, c) = self.angle.sin_cos();
        self.pos + local.rotated(s, c)
    }

    /// Corners in counter-clockwise order, starting bottom-left in body space.
    pub fn corners(&self) -> [Vec2; 4] {
        let hw = self.spec.width * 0.5;
        let hh = self.spec.height * 0.5;
        [
            self.to_world(Vec2::new(-hw, -hh)),
            self.to_world(Vec2::new(hw, -hh)),
            self.to_world(Vec2::new(hw, hh)),
            self.to_world(Vec2::new(-hw, hh)),
        ]
    }

    /// Velocity of the body at world-space offset `r` from its centre:
    /// `v + ω × r`.
    pub fn point_velocity(&self, r: Vec2) -> Vec2 {
        self.vel + r.perp() * self.angular_vel
    }

    /// Lowest point of the body.
    pub fn bottom(&self) -> f32 {
        self.corners().iter().fold(f32::INFINITY, |m, c| m.min(c.y))
    }

    /// Fills `out` with the cells of a `cols × rows` grid that are under the
    /// surface. A cell's wet fraction is linear in its depth across its
    /// vertical extent, so a straddling row contributes exactly its wet
    /// area when the box is level, and buoyancy changes smoothly (no
    /// popping) as cells cross the waterline.
    pub fn sample_submerged(
        &self,
        surface: &dyn Surface,
        cols: usize,
        rows: usize,
        out: &mut Vec<SubmergedCell>,
    ) {
        out.clear();
        let cw = self.spec.width / cols as f32;
        let ch = self.spec.height / rows as f32;
        let area = cw * ch;
        let (s, c) = self.angle.sin_cos();
        // Vertical extent of one rotated cell.
        let extent = (c.abs() * ch + s.abs() * cw).max(1e-6);
        for row in 0..rows {
            for col in 0..cols {
                let local = Vec2::new(
                    -0.5 * self.spec.width + (col as f32 + 0.5) * cw,
                    -0.5 * self.spec.height + (row as f32 + 0.5) * ch,
                );
                let r = local.rotated(s, c);
                let pos = self.pos + r;
                let depth = surface.height_at(pos.x) - pos.y;
                let wet = (depth / extent + 0.5).clamp(0.0, 1.0);
                if wet > 0.0 {
                    out.push(SubmergedCell {
                        pos,
                        wet_area: area * wet,
                        point_vy: self.point_velocity(r).y,
                    });
                }
            }
        }
    }

    /// One integration step: buoyancy and drag from `cells` (sampled this
    /// step by [`Body::sample_submerged`]), gravity, then contacts with the
    /// pool's walls and floor.
    pub fn integrate(
        &mut self,
        dt: f32,
        surface: &dyn Surface,
        fluid: &FluidConfig,
        bounds: &Bounds,
        cells: &[SubmergedCell],
    ) {
        let mut force = Vec2::new(0.0, -self.mass * fluid.gravity);
        let mut torque = 0.0;
        let mut wet_area = 0.0;
        let mut water_vy = 0.0;
        for cell in cells {
            // Pressure pushes along the surface normal (−slope, 1), so a
            // floating body slides down the face of a wave, not just up.
            let lift = fluid.density * fluid.gravity * cell.wet_area;
            let slope = surface.slope_at(cell.pos.x);
            let f = Vec2::new(-slope * lift, lift);
            force += f;
            torque += (cell.pos - self.pos).cross(f);
            wet_area += cell.wet_area;
            water_vy += surface.velocity_at(cell.pos.x) * cell.wet_area;
        }
        let total_area = self.spec.width * self.spec.height;
        self.submerged = (wet_area / total_area).clamp(0.0, 1.0);

        // Drag acts on velocity relative to the water around the body, so a
        // floating box rides a swell instead of fighting it.
        if wet_area > 0.0 {
            water_vy /= wet_area;
        }
        let relative = Vec2::new(self.vel.x, self.vel.y - water_vy);
        let linear_decay = (-fluid.drag * self.submerged * dt).exp();
        let angular_decay = (-fluid.angular_drag * self.submerged * dt).exp();

        self.vel += force * (dt / self.mass);
        self.vel += relative * (linear_decay - 1.0);
        self.angular_vel += torque / self.inertia * dt;
        self.angular_vel *= angular_decay;
        self.pos += self.vel * dt;
        self.angle += self.angular_vel * dt;

        self.resolve_bounds(bounds, fluid);
    }

    /// Keeps the box inside the pool. First every penetrating corner is
    /// pushed back out (the deepest one per wall decides the shift), then
    /// the corners touching a wall get contact impulses with Coulomb
    /// friction. The impulse acts at the corner rather than the centre, so
    /// a box landing on one corner rotates flat on its own. Two corners on
    /// the floor fight each other (fixing one's velocity disturbs the
    /// other's through rotation), so the impulses are iterated a few times,
    /// sequential-impulse style, until both agree.
    fn resolve_bounds(&mut self, bounds: &Bounds, fluid: &FluidConfig) {
        let walls = [
            (Vec2::new(0.0, 1.0), bounds.floor),
            (Vec2::new(1.0, 0.0), bounds.left),
            (Vec2::new(-1.0, 0.0), -bounds.right),
        ];
        let mut touching = false;
        for &(normal, offset) in &walls {
            // Signed distance of a corner from the wall plane `n·p = offset`.
            let deepest = self
                .corners()
                .iter()
                .map(|c| c.dot(normal) - offset)
                .fold(f32::INFINITY, f32::min);
            if deepest < 0.0 {
                self.pos += normal * -deepest;
                touching = true;
            }
        }
        if !touching {
            return;
        }
        for iteration in 0..CONTACT_ITERATIONS {
            let restitution = if iteration == 0 {
                fluid.restitution
            } else {
                0.0
            };
            for &(normal, offset) in &walls {
                for corner in self.corners() {
                    if corner.dot(normal) - offset <= CONTACT_SLOP {
                        self.contact(corner, normal, restitution, fluid.friction);
                    }
                }
            }
        }
    }

    fn contact(&mut self, point: Vec2, normal: Vec2, restitution: f32, friction: f32) {
        let r = point - self.pos;
        let vn = self.point_velocity(r).dot(normal);
        if vn >= 0.0 {
            return;
        }
        let inv_mass = 1.0 / self.mass;
        let inv_inertia = 1.0 / self.inertia;
        let rn = r.cross(normal);
        let jn = -(1.0 + restitution) * vn / (inv_mass + rn * rn * inv_inertia);
        self.apply_impulse(r, normal * jn);

        let tangent = normal.perp();
        let vt = self.point_velocity(r).dot(tangent);
        let rt = r.cross(tangent);
        let jt = (-vt / (inv_mass + rt * rt * inv_inertia)).clamp(-friction * jn, friction * jn);
        self.apply_impulse(r, tangent * jt);
    }

    fn apply_impulse(&mut self, r: Vec2, j: Vec2) {
        self.vel += j * (1.0 / self.mass);
        self.angular_vel += r.cross(j) / self.inertia;
    }
}
