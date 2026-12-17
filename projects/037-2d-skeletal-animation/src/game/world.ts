/** The demo scene: one hero, a looping row of vines, and what their events cause. */
import { boneOrigin, type AnimationEvent, type Animator, type Rig, type Rng, type Vec2 } from "../core";
import { Dust } from "./dust";
import { Hero, type HeroIntent } from "./hero";
import { Vine } from "./vine";

const VINE_COUNT = 3;
const VINE_SPACING = 620;
const BITE_REACH = 48;
/** Biting height: a hero above this has jumped clear. */
const BITE_HEIGHT = 60;

export class World {
  readonly hero: Hero;
  readonly vines: readonly Vine[];
  readonly dust: Dust;

  constructor(heroRig: Rig, vineRig: Rig, rng: Rng) {
    this.hero = new Hero(heroRig);
    this.vines = Array.from({ length: VINE_COUNT }, (_, i) => new Vine(vineRig, (i - 1) * VINE_SPACING + 300, rng()));
    this.dust = new Dust(rng);
  }

  step(intent: HeroIntent, dt: number): void {
    for (const event of this.hero.step(intent, dt)) this.onHeroEvent(event);
    for (const vine of this.vines) {
      this.recycle(vine);
      for (const event of vine.step(this.hero.x, dt)) {
        if (event.name === "bite") this.onBite(eventPosition(vine.animator, event));
      }
    }
    this.dust.step(dt);
  }

  private onHeroEvent(event: AnimationEvent): void {
    const at = { x: eventPosition(this.hero.animator, event).x, y: 0 };
    if (event.name === "footstep") this.dust.burst(at, event.clip === "run" ? 4 : 2, 22);
    if (event.name === "thud") this.dust.burst(at, 12, 90);
  }

  private onBite(mouth: Vec2): void {
    const inReach = Math.abs(this.hero.x - mouth.x) < BITE_REACH && this.hero.y < BITE_HEIGHT;
    if (inReach) this.hero.flinch();
  }

  /** Moves a vine left far behind to the front of the row, so the street never ends. */
  private recycle(vine: Vine): void {
    const row = VINE_COUNT * VINE_SPACING;
    const gap = vine.x - this.hero.x;
    if (Math.abs(gap) > row / 2) vine.x -= Math.sign(gap) * row;
  }
}

/** An event happens at its bone, or at the character's root if it names none. */
function eventPosition(animator: Animator, event: AnimationEvent): Vec2 {
  return boneOrigin(animator.world, event.bone ?? 0);
}
