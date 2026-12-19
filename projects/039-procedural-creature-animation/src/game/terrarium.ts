import { Creature, mulberry32, randomPoint, range, Wanderer, type Arena, type CreatureSpec, type Rng, type Vec2 } from "../core";

export interface Resident {
  readonly id: number;
  readonly creature: Creature;
  readonly wanderer: Wanderer;
}

export const MAX_RESIDENTS = 12;

/**
 * The demo's rules: a walled arena of wandering creatures, one of which can
 * be called over with the pointer. Free of the DOM, so it runs in tests.
 */
export class Terrarium {
  private readonly list: Resident[] = [];
  private nextId = 1;
  private selectedIndex = 0;

  constructor(
    readonly arena: Arena,
    private readonly rng: Rng,
    species: readonly CreatureSpec[],
  ) {
    for (const spec of species) this.spawn(spec);
  }

  get residents(): readonly Resident[] {
    return this.list;
  }

  get selected(): Resident | undefined {
    return this.list[this.selectedIndex];
  }

  /** Add a creature at a random spot; returns null when the terrarium is full. */
  spawn(spec: CreatureSpec, at: Vec2 = randomPoint(this.rng, this.arena)): Resident | null {
    if (this.list.length >= MAX_RESIDENTS) return null;
    const creature = new Creature(spec, at, range(this.rng, -Math.PI, Math.PI));
    // Each wanderer gets its own stream so adding a creature does not
    // reshuffle where the others decide to go.
    const seed = Math.floor(this.rng() * 2 ** 32);
    const resident: Resident = { id: this.nextId++, creature, wanderer: new Wanderer(mulberry32(seed), this.arena) };
    this.list.push(resident);
    return resident;
  }

  selectNext(): void {
    if (this.list.length > 0) this.selectedIndex = (this.selectedIndex + 1) % this.list.length;
  }

  /** The selected creature heads for `pointer` when given; everyone else wanders. */
  step(dt: number, pointer: Vec2 | null): void {
    this.list.forEach((resident, i) => {
      const { creature, wanderer } = resident;
      const target = i === this.selectedIndex && pointer ? pointer : wanderer.next(creature.position, dt);
      creature.update(target, dt);
    });
  }
}

