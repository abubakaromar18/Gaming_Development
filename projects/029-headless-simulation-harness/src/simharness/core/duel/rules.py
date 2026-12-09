"""Arena Duel rules: a small 1v1 ability game for the harness to exercise.

Turn structure for the active fighter:

1. Choose an ability that is affordable and off cooldown (or ``STUNNED`` if
   stunned, which is the only option).
2. Pay its energy cost, tick the fighter's other cooldowns down, put the used
   ability on cooldown, and resolve its effects in order. The match ends the
   moment either fighter reaches 0 hp.
3. The opponent's turn begins: their shield expires, poison ticks (and can
   kill them), and they regenerate energy.

All arithmetic is integer, so a seed produces bit-identical matches on every
platform and Python version.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from random import Random

from .heroes import DEFAULT_RULESET, Ability, EffectKind, HeroSpec, Ruleset

STUNNED = "Stunned"


@dataclass
class Fighter:
    spec: HeroSpec
    hp: int
    energy: int
    shield: int = 0
    poison_damage: int = 0
    poison_turns: int = 0
    stunned_turns: int = 0
    cooldowns: dict[str, int] = field(default_factory=dict)

    @property
    def alive(self) -> bool:
        return self.hp > 0

    def describe(self) -> str:
        status = []
        if self.shield:
            status.append(f"shield {self.shield}")
        if self.poison_turns:
            status.append(f"poison {self.poison_damage}x{self.poison_turns}")
        if self.stunned_turns:
            status.append("stunned")
        extra = f" ({', '.join(status)})" if status else ""
        return f"{self.spec.name} {self.hp}/{self.spec.max_hp}hp {self.energy}en{extra}"


@dataclass
class DuelState:
    fighters: tuple[Fighter, Fighter]
    active: int = 0
    turn: int = 0
    winner: int | None = None


class DuelGame:
    """Implements the harness's ``Game`` protocol for Arena Duel."""

    name = "arena-duel"

    def __init__(self, ruleset: Ruleset = DEFAULT_RULESET) -> None:
        if not ruleset.heroes:
            raise ValueError("ruleset has no heroes")
        if ruleset.crit_multiplier_percent < 100:
            raise ValueError("crit_multiplier_percent must be at least 100")
        self.ruleset = ruleset
        self.roster: Mapping[str, HeroSpec] = ruleset.heroes

    @property
    def crit_multiplier_percent(self) -> int:
        return self.ruleset.crit_multiplier_percent

    # --- Game protocol -------------------------------------------------------

    def entrants(self) -> Sequence[str]:
        return list(self.roster)

    def action_labels(self, entrant: str) -> Sequence[str]:
        return [a.name for a in self.roster[entrant].abilities]

    def new_match(self, lineup: tuple[str, str], rng: Random) -> DuelState:
        fighters = []
        for seat, name in enumerate(lineup):
            if name not in self.roster:
                raise KeyError(f"unknown hero {name!r}")
            spec = self.roster[name]
            # Everyone starts at half energy so the opening turns aren't all-in
            # bursts. The second seat starts shielded: the shield soaks up the
            # first mover's opener and expires when seat 1's own turn begins.
            shield = self.ruleset.second_seat_shield if seat == 1 else 0
            fighters.append(Fighter(spec=spec, hp=spec.max_hp, energy=spec.max_energy // 2, shield=shield))
        return DuelState(fighters=(fighters[0], fighters[1]))

    def current_seat(self, state: DuelState) -> int:
        return state.active

    def legal_actions(self, state: DuelState) -> list[str]:
        if state.winner is not None:
            return []
        me = state.fighters[state.active]
        if me.stunned_turns > 0:
            return [STUNNED]
        return [a.name for a in me.spec.abilities if a.cost <= me.energy and me.cooldowns.get(a.name, 0) == 0]

    def apply(self, state: DuelState, action: str, rng: Random) -> None:
        if state.winner is not None:
            raise ValueError("the match is already over")
        if action not in self.legal_actions(state):
            raise ValueError(f"{action!r} is not legal for {state.fighters[state.active].spec.name}")
        seat = state.active
        me, foe = state.fighters[seat], state.fighters[1 - seat]

        _tick_cooldowns(me)
        if action == STUNNED:
            me.stunned_turns -= 1
        else:
            ability = me.spec.ability(action)
            me.energy -= ability.cost
            if ability.cooldown:
                me.cooldowns[ability.name] = ability.cooldown
            self._resolve(ability, me, foe, rng)
            if not foe.alive:
                state.winner = seat
                return

        state.turn += 1
        state.active = 1 - seat
        _begin_turn(foe)
        if not foe.alive:  # killed by poison at the start of their own turn
            state.winner = seat

    def is_over(self, state: DuelState) -> bool:
        return state.winner is not None

    def winner(self, state: DuelState) -> int | None:
        return state.winner

    def check_invariants(self, state: DuelState) -> list[str]:
        problems: list[str] = []
        if state.active not in (0, 1):
            problems.append(f"active seat {state.active} is not 0 or 1")
        for seat, f in enumerate(state.fighters):
            who = f"seat {seat} {f.spec.name}"
            if not 0 <= f.hp <= f.spec.max_hp:
                problems.append(f"{who} hp {f.hp} outside 0..{f.spec.max_hp}")
            if not 0 <= f.energy <= f.spec.max_energy:
                problems.append(f"{who} energy {f.energy} outside 0..{f.spec.max_energy}")
            for label, value in (("shield", f.shield), ("poison", f.poison_turns), ("stun", f.stunned_turns)):
                if value < 0:
                    problems.append(f"{who} {label} {value} is negative")
            for name, remaining in f.cooldowns.items():
                limit = f.spec.ability(name).cooldown
                if not 0 <= remaining <= limit:
                    problems.append(f"{who} cooldown {name} {remaining} outside 0..{limit}")
        dead = [seat for seat, f in enumerate(state.fighters) if not f.alive]
        if state.winner is None and dead:
            problems.append(f"seat {dead[0]} is dead but no winner was declared")
        if state.winner is not None and dead != [1 - state.winner]:
            problems.append(f"winner {state.winner} declared but dead seats are {dead}")
        return problems

    def action_label(self, state: DuelState, action: str) -> str:
        return action

    def describe(self, state: DuelState) -> str:
        a, b = state.fighters
        return f"{a.describe()} | {b.describe()}"

    # --- effects -------------------------------------------------------------

    def _resolve(self, ability: Ability, me: Fighter, foe: Fighter, rng: Random) -> None:
        for effect in ability.effects:
            kind = effect.kind
            if kind in (EffectKind.DAMAGE, EffectKind.DRAIN):
                dealt = self._hit(me, foe, effect.amount + rng.randint(0, effect.spread), rng)
                if kind is EffectKind.DRAIN:
                    _heal(me, dealt // 2)
            elif kind is EffectKind.HEAL:
                _heal(me, effect.amount)
            elif kind is EffectKind.SHIELD:
                me.shield += effect.amount
            elif kind is EffectKind.POISON:
                # Re-applying refreshes rather than stacks, so poison can't snowball.
                foe.poison_damage, foe.poison_turns = effect.amount, effect.turns
            elif kind is EffectKind.STUN:
                foe.stunned_turns = max(foe.stunned_turns, effect.turns)
            if not foe.alive:
                return

    def _hit(self, me: Fighter, foe: Fighter, raw: int, rng: Random) -> int:
        """Roll a crit, apply the shield, and return the damage that reached hp."""
        if rng.randrange(100) < me.spec.crit_percent:
            raw = raw * self.crit_multiplier_percent // 100
        absorbed = min(foe.shield, raw)
        foe.shield -= absorbed
        dealt = min(foe.hp, raw - absorbed)
        foe.hp -= dealt
        return dealt


def _tick_cooldowns(fighter: Fighter) -> None:
    for name, remaining in fighter.cooldowns.items():
        if remaining > 0:
            fighter.cooldowns[name] = remaining - 1


def _heal(fighter: Fighter, amount: int) -> None:
    fighter.hp = min(fighter.spec.max_hp, fighter.hp + amount)


def _begin_turn(fighter: Fighter) -> None:
    fighter.shield = 0
    if fighter.poison_turns > 0:
        fighter.hp = max(0, fighter.hp - fighter.poison_damage)
        fighter.poison_turns -= 1
        if fighter.poison_turns == 0:
            fighter.poison_damage = 0
    fighter.energy = min(fighter.spec.max_energy, fighter.energy + fighter.spec.energy_regen)
