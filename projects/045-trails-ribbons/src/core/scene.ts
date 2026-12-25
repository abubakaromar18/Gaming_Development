import type { Rng } from "./rng";
import type { Edge } from "./ribbon";
import { SwordSwing, type SwingConfig } from "./swing";
import { Trail, validateTrailConfig, type TrailConfig } from "./trail";
import { add, distance, fromAngle, scale, sub, vec, type Vec2 } from "./vec";

/**
 * The demo world: a cursor that leaves a trail, bouncing projectiles that
 * each own a trail, and a sword that leaves a swoosh. Pure simulation; the
 * browser shell feeds it input and fixed steps and draws what it exposes.
 */
export interface ProjectileConfig {
  readonly speed: number;
  /** Total cone angle of a burst, radians. */
  readonly spread: number;
  readonly burst: number;
  /** Seconds before a projectile expires. */
  readonly lifetime: number;
  /** Floor bounces before a projectile expires. */
  readonly maxBounces: number;
  /** Projectiles (alive or still fading) beyond this are not spawned. */
  readonly maxActive: number;
  readonly trail: TrailConfig;
}

export interface SceneConfig {
  readonly width: number;
  readonly height: number;
  /** Downward acceleration, px/s². */
  readonly gravity: number;
  /** Fraction of speed kept on a bounce. */
  readonly restitution: number;
  readonly pivot: Vec2;
  readonly projectile: ProjectileConfig;
  readonly cursorTrail: TrailConfig;
  readonly sword: SwingConfig;
  readonly swordTrail: TrailConfig;
}

export const DEFAULT_SCENE: SceneConfig = {
  width: 960,
  height: 540,
  gravity: 900,
  restitution: 0.72,
  pivot: vec(480, 400),
  projectile: {
    speed: 820,
    spread: 0.35,
    burst: 5,
    lifetime: 3,
    maxBounces: 3,
    maxActive: 80,
    trail: { lifetime: 0.45, minSpacing: 6, maxSamples: 96 },
  },
  cursorTrail: { lifetime: 0.6, minSpacing: 4, maxSamples: 128 },
  sword: { innerRadius: 30, outerRadius: 150, arc: Math.PI * 1.1, duration: 0.22 },
  swordTrail: { lifetime: 0.18, minSpacing: 2, maxSamples: 64 },
};

export interface SceneInput {
  readonly pointer: Vec2 | null;
  /** One-shot: fire a burst toward the pointer this step. */
  readonly fire: boolean;
  /** One-shot: start a sword swing this step. */
  readonly swing: boolean;
}

export interface Projectile {
  readonly id: number;
  pos: Vec2;
  vel: Vec2;
  age: number;
  bounces: number;
  /** A dead projectile stops emitting but stays listed until its trail has faded. */
  alive: boolean;
  readonly trail: Trail<Vec2>;
}

export class Scene {
  readonly cursor: Trail<Vec2>;
  readonly sword: SwordSwing;
  readonly swoosh: Trail<Edge>;
  private readonly list: Projectile[] = [];
  private clock = 0;
  private nextId = 1;

  constructor(
    readonly config: SceneConfig,
    private readonly rng: Rng,
  ) {
    if (!(config.width > 0 && config.height > 0)) throw new RangeError("scene needs a positive size");
    if (!(config.restitution >= 0 && config.restitution <= 1)) throw new RangeError("restitution must be in [0, 1]");
    validateTrailConfig(config.projectile.trail);
    this.cursor = new Trail(config.cursorTrail, distance);
    this.sword = new SwordSwing(config.sword, -Math.PI * 0.95);
    this.swoosh = new Trail(config.swordTrail, (p, q) => distance(p.b, q.b));
  }

  get time(): number {
    return this.clock;
  }

  get projectiles(): readonly Projectile[] {
    return this.list;
  }

  step(input: SceneInput, dt: number): void {
    if (!(dt > 0)) throw new RangeError(`dt must be > 0, got ${dt}`);
    this.clock += dt;
    const now = this.clock;

    if (input.pointer) this.cursor.emit(input.pointer, now);
    this.cursor.prune(now);

    if (input.fire) this.fire(input.pointer);
    if (input.swing) this.sword.start();
    this.stepSword(dt, now);
    this.stepProjectiles(dt, now);
  }

  private stepSword(dt: number, now: number): void {
    const wasSwinging = this.sword.swinging;
    this.sword.update(dt);
    // Emit on the step the swing ends too, so the swoosh reaches the final pose.
    if (wasSwinging || this.sword.swinging) this.swoosh.emit(this.sword.edge(this.config.pivot), now);
    this.swoosh.prune(now);
  }

  private fire(pointer: Vec2 | null): void {
    const { pivot, projectile: cfg } = this.config;
    const toward = pointer ? sub(pointer, pivot) : vec(0, -1);
    const aim = Math.atan2(toward.y, toward.x);
    for (let i = 0; i < cfg.burst && this.list.length < cfg.maxActive; i++) {
      const angle = aim + (this.rng() - 0.5) * cfg.spread;
      const speed = cfg.speed * (0.85 + 0.3 * this.rng());
      const p: Projectile = {
        id: this.nextId++,
        pos: pivot,
        vel: fromAngle(angle, speed),
        age: 0,
        bounces: 0,
        alive: true,
        trail: new Trail(cfg.trail, distance),
      };
      p.trail.emit(p.pos, this.clock);
      this.list.push(p);
    }
  }

  /** Semi-implicit Euler with wall and floor bounces. The open ceiling lets shots arc off-screen and fall back. */
  private stepProjectiles(dt: number, now: number): void {
    const { width, height, gravity, restitution, projectile: cfg } = this.config;
    for (const p of this.list) {
      if (p.alive) {
        p.vel = add(p.vel, vec(0, gravity * dt));
        p.pos = add(p.pos, scale(p.vel, dt));
        p.age += dt;
        if (p.pos.x < 0 || p.pos.x > width) {
          p.pos = vec(p.pos.x < 0 ? 0 : width, p.pos.y);
          p.vel = vec(-p.vel.x * restitution, p.vel.y);
        }
        if (p.pos.y > height) {
          p.pos = vec(p.pos.x, height);
          p.vel = vec(p.vel.x * restitution, -p.vel.y * restitution);
          p.bounces++;
        }
        p.trail.emit(p.pos, now);
        if (p.age >= cfg.lifetime || p.bounces > cfg.maxBounces) p.alive = false;
      }
      p.trail.prune(now);
    }
    // Remove fully faded projectiles in place, keeping order stable.
    let write = 0;
    for (const p of this.list) if (p.alive || !p.trail.isEmpty) this.list[write++] = p;
    this.list.length = write;
  }
}
