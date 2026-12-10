/**
 * "Rock Breaker" simulation: a wrap-around arcade shooter in the Asteroids
 * tradition. Pure TypeScript: time arrives as `dt`, randomness as an injected
 * RNG, and side effects leave only as queued events. The world is mutated in
 * place for speed (bullets and particles live in preallocated pools), and every
 * body keeps its previous position so the renderer can interpolate.
 */
import { clamp, Pool, randInt, randRange, wrap, wrappedDistanceSq, type EventSink, type Rng } from "../engine";
import type { GameConfig, RockSize } from "./config";
import type { GameEvents } from "./types";

export interface Body {
  x: number;
  y: number;
  /** Position at the start of the last step, for render interpolation. */
  px: number;
  py: number;
  vx: number;
  vy: number;
}

export interface Ship extends Body {
  angle: number;
  pangle: number;
  alive: boolean;
  thrusting: boolean;
  invulnerable: number;
  respawnTimer: number;
  fireCooldown: number;
}

export interface Rock extends Body {
  readonly id: number;
  readonly size: RockSize;
  readonly shape: number;
  readonly spin: number;
  angle: number;
  pangle: number;
}

export interface Bullet extends Body {
  life: number;
}

export interface Particle extends Body {
  life: number;
  maxLife: number;
}

export type WorldPhase = "playing" | "waveClear" | "gameOver";

export interface World {
  readonly cfg: GameConfig;
  readonly ship: Ship;
  rocks: Rock[];
  readonly bullets: Pool<Bullet>;
  readonly particles: Pool<Particle>;
  score: number;
  lives: number;
  wave: number;
  nextExtraLife: number;
  phase: WorldPhase;
  waveTimer: number;
  nextRockId: number;
}

export interface ShipControls {
  readonly turn: -1 | 0 | 1;
  readonly thrust: boolean;
  readonly fire: boolean;
}

export const NO_CONTROLS: ShipControls = { turn: 0, thrust: false, fire: false };

const body = (): Body => ({ x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0 });

export function createWorld(cfg: GameConfig, rng: Rng, events: EventSink<GameEvents>): World {
  const cx = cfg.width / 2;
  const cy = cfg.height / 2;
  const world: World = {
    cfg,
    ship: {
      ...body(),
      x: cx,
      y: cy,
      px: cx,
      py: cy,
      angle: -Math.PI / 2,
      pangle: -Math.PI / 2,
      alive: true,
      thrusting: false,
      invulnerable: cfg.ship.invulnerableTime,
      respawnTimer: 0,
      fireCooldown: 0,
    },
    rocks: [],
    bullets: new Pool<Bullet>(cfg.maxBullets, () => ({ ...body(), life: 0 })),
    particles: new Pool<Particle>(cfg.maxParticles, () => ({ ...body(), life: 0, maxLife: 1 })),
    score: 0,
    lives: cfg.startLives,
    wave: 0,
    nextExtraLife: cfg.extraLifeEvery,
    phase: "playing",
    waveTimer: 0,
    nextRockId: 1,
  };
  startWave(world, rng, events);
  return world;
}

/** Advance the world by one fixed step. */
export function updateWorld(world: World, controls: ShipControls, dt: number, rng: Rng, events: EventSink<GameEvents>): void {
  if (!(dt > 0)) throw new RangeError(`dt must be positive, got ${dt}`);
  if (world.phase === "gameOver") {
    // Let the debris settle behind the game-over screen.
    updateBullets(world, dt);
    updateParticles(world, dt);
    stepRocks(world.rocks, dt, world.cfg);
    return;
  }

  updateShip(world, controls, dt, rng, events);
  updateBullets(world, dt);
  stepRocks(world.rocks, dt, world.cfg);
  updateParticles(world, dt);
  resolveBulletHits(world, rng, events);
  resolveShipHit(world, rng, events);
  awardExtraLives(world, events);
  advanceWaves(world, dt, rng, events);
}

/** Move and spin rocks; exported for decorative use (title screen). */
export function stepRocks(rocks: Rock[], dt: number, cfg: Pick<GameConfig, "width" | "height">): void {
  for (const r of rocks) {
    r.px = r.x;
    r.py = r.y;
    r.pangle = r.angle;
    r.x = wrap(r.x + r.vx * dt, cfg.width);
    r.y = wrap(r.y + r.vy * dt, cfg.height);
    r.angle += r.spin * dt;
  }
}

export function makeRock(world: Pick<World, "cfg" | "nextRockId">, size: RockSize, x: number, y: number, rng: Rng): Rock {
  const { rocks } = world.cfg;
  const heading = randRange(rng, 0, Math.PI * 2);
  const speed = randRange(rng, rocks.minSpeed[size], rocks.maxSpeed[size]);
  const angle = randRange(rng, 0, Math.PI * 2);
  return {
    id: world.nextRockId++,
    size,
    shape: randInt(rng, rocks.shapeVariants),
    spin: randRange(rng, -rocks.maxSpin, rocks.maxSpin),
    x,
    y,
    px: x,
    py: y,
    vx: Math.cos(heading) * speed,
    vy: Math.sin(heading) * speed,
    angle,
    pangle: angle,
  };
}

function startWave(world: World, rng: Rng, events: EventSink<GameEvents>): void {
  const { cfg, ship } = world;
  world.wave++;
  world.phase = "playing";
  const count = Math.min(cfg.baseRocks + world.wave - 1, cfg.maxRocksPerWave);
  // Spawn away from the ship so a new wave can't kill the player instantly.
  const minDistSq = (cfg.ship.safeRadius * 1.5) ** 2;
  for (let i = 0; i < count; i++) {
    // Fallback if every attempt lands too close: the point opposite the ship on the torus.
    let x = wrap(ship.x + cfg.width / 2, cfg.width);
    let y = wrap(ship.y + cfg.height / 2, cfg.height);
    for (let attempt = 0; attempt < 32; attempt++) {
      const cx = randRange(rng, 0, cfg.width);
      const cy = randRange(rng, 0, cfg.height);
      if (wrappedDistanceSq(cx, cy, ship.x, ship.y, cfg.width, cfg.height) >= minDistSq) {
        x = cx;
        y = cy;
        break;
      }
    }
    world.rocks.push(makeRock(world, 3, x, y, rng));
  }
  events.enqueue("waveStarted", { wave: world.wave, rocks: count });
}

function updateShip(world: World, controls: ShipControls, dt: number, rng: Rng, events: EventSink<GameEvents>): void {
  const { ship, cfg } = world;
  ship.px = ship.x;
  ship.py = ship.y;
  ship.pangle = ship.angle;

  if (!ship.alive) {
    tryRespawn(world, dt, events);
    return;
  }

  ship.angle += controls.turn * cfg.ship.turnSpeed * dt;
  ship.thrusting = controls.thrust;
  const dirX = Math.cos(ship.angle);
  const dirY = Math.sin(ship.angle);
  if (controls.thrust) {
    ship.vx += dirX * cfg.ship.thrust * dt;
    ship.vy += dirY * cfg.ship.thrust * dt;
  }
  // Exponential decay is frame-rate independent, unlike `v *= 0.99` per step.
  const damping = Math.exp(-cfg.ship.drag * dt);
  ship.vx *= damping;
  ship.vy *= damping;
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed > cfg.ship.maxSpeed) {
    const k = cfg.ship.maxSpeed / speed;
    ship.vx *= k;
    ship.vy *= k;
  }
  ship.x = wrap(ship.x + ship.vx * dt, cfg.width);
  ship.y = wrap(ship.y + ship.vy * dt, cfg.height);
  ship.invulnerable = Math.max(0, ship.invulnerable - dt);
  ship.fireCooldown = Math.max(0, ship.fireCooldown - dt);

  if (controls.fire && ship.fireCooldown === 0) fire(world, dirX, dirY, events);
  if (controls.thrust && rng() < 0.6) exhaust(world, dirX, dirY, rng);
}

function fire(world: World, dirX: number, dirY: number, events: EventSink<GameEvents>): void {
  const { ship, cfg } = world;
  const bullet = world.bullets.acquire();
  if (!bullet) return; // all bullets in flight: the classic Asteroids shot limit
  bullet.x = bullet.px = ship.x + dirX * cfg.ship.radius;
  bullet.y = bullet.py = ship.y + dirY * cfg.ship.radius;
  bullet.vx = ship.vx + dirX * cfg.ship.bulletSpeed;
  bullet.vy = ship.vy + dirY * cfg.ship.bulletSpeed;
  bullet.life = cfg.ship.bulletLife;
  ship.fireCooldown = cfg.ship.fireInterval;
  events.enqueue("shotFired", { x: bullet.x, y: bullet.y });
}

function tryRespawn(world: World, dt: number, events: EventSink<GameEvents>): void {
  const { ship, cfg } = world;
  if (world.lives <= 0) return;
  ship.respawnTimer = Math.max(0, ship.respawnTimer - dt);
  if (ship.respawnTimer > 0) return;
  const cx = cfg.width / 2;
  const cy = cfg.height / 2;
  const safeSq = cfg.ship.safeRadius ** 2;
  const blocked = world.rocks.some((r) => wrappedDistanceSq(r.x, r.y, cx, cy, cfg.width, cfg.height) < safeSq);
  if (blocked) return; // wait for the centre to clear
  Object.assign(ship, { x: cx, y: cy, px: cx, py: cy, vx: 0, vy: 0, angle: -Math.PI / 2, pangle: -Math.PI / 2 });
  ship.alive = true;
  ship.invulnerable = cfg.ship.invulnerableTime;
  ship.fireCooldown = 0;
  events.enqueue("shipRespawned", { lives: world.lives });
}

function updateBullets(world: World, dt: number): void {
  const { cfg } = world;
  world.bullets.forEachActive((b) => {
    b.life -= dt;
    if (b.life <= 0) {
      world.bullets.release(b);
      return;
    }
    b.px = b.x;
    b.py = b.y;
    b.x = wrap(b.x + b.vx * dt, cfg.width);
    b.y = wrap(b.y + b.vy * dt, cfg.height);
  });
}

function updateParticles(world: World, dt: number): void {
  world.particles.forEachActive((p) => {
    p.life -= dt;
    if (p.life <= 0) {
      world.particles.release(p);
      return;
    }
    p.px = p.x;
    p.py = p.y;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  });
}

function resolveBulletHits(world: World, rng: Rng, events: EventSink<GameEvents>): void {
  const { cfg } = world;
  const destroyed = new Set<number>();
  const spawned: Rock[] = [];

  world.bullets.forEachActive((b) => {
    for (const rock of world.rocks) {
      if (destroyed.has(rock.id)) continue;
      const r = cfg.rocks.radius[rock.size];
      if (wrappedDistanceSq(b.x, b.y, rock.x, rock.y, cfg.width, cfg.height) > r * r) continue;

      destroyed.add(rock.id);
      world.bullets.release(b);
      const points = cfg.rocks.points[rock.size];
      world.score += points;
      if (rock.size > 1) {
        const child = (rock.size - 1) as RockSize;
        spawned.push(makeRock(world, child, rock.x, rock.y, rng), makeRock(world, child, rock.x, rock.y, rng));
      }
      explode(world, rock.x, rock.y, cfg.particlesPerExplosion, rng);
      events.enqueue("rockDestroyed", { size: rock.size, x: rock.x, y: rock.y, points });
      return; // one bullet destroys at most one rock
    }
  });

  if (destroyed.size > 0) world.rocks = world.rocks.filter((r) => !destroyed.has(r.id)).concat(spawned);
}

function resolveShipHit(world: World, rng: Rng, events: EventSink<GameEvents>): void {
  const { ship, cfg } = world;
  if (!ship.alive || ship.invulnerable > 0) return;
  const hit = world.rocks.some((rock) => {
    const reach = cfg.rocks.radius[rock.size] + cfg.ship.radius * 0.8; // slightly forgiving hitbox
    return wrappedDistanceSq(ship.x, ship.y, rock.x, rock.y, cfg.width, cfg.height) < reach * reach;
  });
  if (!hit) return;

  ship.alive = false;
  ship.thrusting = false;
  ship.respawnTimer = cfg.ship.respawnDelay;
  world.lives--;
  explode(world, ship.x, ship.y, cfg.particlesPerExplosion * 2, rng);
  events.enqueue("shipDestroyed", { x: ship.x, y: ship.y, livesLeft: world.lives });
  if (world.lives <= 0) {
    world.phase = "gameOver";
    events.enqueue("gameOver", { score: world.score, wave: world.wave });
  }
}

function awardExtraLives(world: World, events: EventSink<GameEvents>): void {
  while (world.score >= world.nextExtraLife) {
    world.lives++;
    world.nextExtraLife += world.cfg.extraLifeEvery;
    events.enqueue("extraLife", { lives: world.lives });
  }
}

function advanceWaves(world: World, dt: number, rng: Rng, events: EventSink<GameEvents>): void {
  if (world.phase === "playing" && world.rocks.length === 0) {
    world.phase = "waveClear";
    world.waveTimer = world.cfg.waveDelay;
  } else if (world.phase === "waveClear") {
    world.waveTimer -= dt;
    if (world.waveTimer <= 0) startWave(world, rng, events);
  }
}

function explode(world: World, x: number, y: number, count: number, rng: Rng): void {
  for (let i = 0; i < count; i++) {
    const p = world.particles.acquire();
    if (!p) return; // cosmetic: dropping particles under load is fine
    const angle = randRange(rng, 0, Math.PI * 2);
    const speed = randRange(rng, 40, 220);
    Object.assign(p, { x, y, px: x, py: y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed });
    p.maxLife = p.life = randRange(rng, 0.3, 0.9);
  }
}

function exhaust(world: World, dirX: number, dirY: number, rng: Rng): void {
  const p = world.particles.acquire();
  if (!p) return;
  const { ship, cfg } = world;
  const x = ship.x - dirX * cfg.ship.radius;
  const y = ship.y - dirY * cfg.ship.radius;
  const spread = randRange(rng, -0.4, 0.4);
  const speed = randRange(rng, 80, 160);
  Object.assign(p, {
    x,
    y,
    px: x,
    py: y,
    vx: ship.vx - (dirX * Math.cos(spread) - dirY * Math.sin(spread)) * speed,
    vy: ship.vy - (dirY * Math.cos(spread) + dirX * Math.sin(spread)) * speed,
  });
  p.maxLife = p.life = randRange(rng, 0.15, 0.35);
}

/** 0..1 remaining life of a particle, for fading. */
export function particleFade(p: Particle): number {
  return clamp(p.life / p.maxLife, 0, 1);
}
