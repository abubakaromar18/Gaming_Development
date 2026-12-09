"""A heuristic Arena Duel agent.

Balance numbers are only as good as the agents producing them: random play
says little about how real players experience a matchup. ``GreedyAgent``
plays like a reasonable new player: it values each available ability by its
expected immediate effect, minus a price for the energy it spends, and takes
the best one. It looks one action ahead, which is cheap enough to run
thousands of matches per second.
"""

from __future__ import annotations

from collections.abc import Sequence
from random import Random

from ..harness.game import Game
from .heroes import Ability, EffectKind, HeroSpec
from .rules import STUNNED, DuelState, Fighter

ENERGY_PRICE = 1.5  # hp-equivalents per energy point spent
LETHAL_BONUS = 1000.0  # always take a kill when one is likely
SHIELD_EFFICIENCY = 0.9  # shields are only worth the damage they'll actually absorb
POISON_EFFICIENCY = 0.8  # damage over time can be outlived
HEAL_URGENCY = 1.2  # healing is worth more than damage when it's needed


def expected_damage(spec: HeroSpec, amount: int, spread: int, crit_multiplier_percent: int) -> float:
    crit_bonus = spec.crit_percent / 100 * (crit_multiplier_percent - 100) / 100
    return (amount + spread / 2) * (1 + crit_bonus)


def threat(spec: HeroSpec, crit_multiplier_percent: int) -> float:
    """The most direct damage ``spec`` can deal with a single ability."""
    best = 0.0
    for ability in spec.abilities:
        total = sum(
            expected_damage(spec, e.amount, e.spread, crit_multiplier_percent)
            for e in ability.effects
            if e.kind in (EffectKind.DAMAGE, EffectKind.DRAIN)
        )
        best = max(best, total)
    return best


def score(ability: Ability, me: Fighter, foe: Fighter, crit_multiplier_percent: int) -> float:
    value = 0.0
    missing = me.spec.max_hp - me.hp
    foe_threat = threat(foe.spec, crit_multiplier_percent)
    direct = 0.0
    for e in ability.effects:
        if e.kind in (EffectKind.DAMAGE, EffectKind.DRAIN):
            hit = expected_damage(me.spec, e.amount, e.spread, crit_multiplier_percent)
            direct += hit
            if e.kind is EffectKind.DRAIN:
                value += min(hit / 2, missing) * HEAL_URGENCY
        elif e.kind is EffectKind.HEAL:
            value += min(e.amount, missing) * HEAL_URGENCY
        elif e.kind is EffectKind.SHIELD:
            value += min(e.amount, foe_threat) * SHIELD_EFFICIENCY
        elif e.kind is EffectKind.POISON and foe.poison_turns == 0:
            value += e.amount * e.turns * POISON_EFFICIENCY
        elif e.kind is EffectKind.STUN and foe.stunned_turns == 0:
            value += foe_threat
    through = max(0.0, direct - foe.shield)
    value += min(through, foe.hp)
    if through >= foe.hp:
        value += LETHAL_BONUS
    return value - ability.cost * ENERGY_PRICE


class GreedyAgent:
    name = "greedy"

    def choose(self, game: Game, state: DuelState, actions: Sequence[str], rng: Random) -> str:
        if list(actions) == [STUNNED]:
            return STUNNED
        crit = getattr(game, "crit_multiplier_percent", 100)
        me, foe = state.fighters[state.active], state.fighters[1 - state.active]
        scored = [(score(me.spec.ability(a), me, foe, crit), a) for a in actions]
        best = max(s for s, _ in scored)
        # Seeded tie-breaking: varied play, still reproducible from the seed.
        return rng.choice([a for s, a in scored if s >= best - 1e-9])
