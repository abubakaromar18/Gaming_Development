/** Short-lived puffs kicked up by animation events. */
import { lerp, type Rng, type Vec2 } from "../core";

export interface Puff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  age: number;
  readonly life: number;
}

const DRAG = 3;

export class Dust {
  private puffs: Puff[] = [];

  constructor(private readonly rng: Rng) {}

  get active(): readonly Readonly<Puff>[] {
    return this.puffs;
  }

  burst(at: Vec2, count: number, spread: number): void {
    for (let i = 0; i < count; i++) {
      this.puffs.push({
        x: at.x,
        y: at.y + 2,
        vx: lerp(-spread, spread, this.rng()),
        vy: lerp(6, 34, this.rng()),
        radius: lerp(2, 5, this.rng()),
        age: 0,
        life: lerp(0.25, 0.55, this.rng()),
      });
    }
  }

  step(dt: number): void {
    const keep = Math.exp(-DRAG * dt);
    for (const puff of this.puffs) {
      puff.age += dt;
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.vx *= keep;
      puff.vy *= keep;
    }
    this.puffs = this.puffs.filter((puff) => puff.age < puff.life);
  }
}
