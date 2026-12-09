"""Data-driven hero definitions for Arena Duel, the game under test.

Heroes are plain data (dicts that round-trip through JSON) validated into
frozen dataclasses. Designers tune numbers here and re-run the harness; no
code changes are needed to try a new hero or a rebalance.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from enum import Enum
from typing import Any


class RosterError(ValueError):
    """A roster definition is malformed. The message names the offending field."""


class EffectKind(str, Enum):
    DAMAGE = "damage"  # amount + randint(0, spread), can crit, absorbed by shield
    DRAIN = "drain"  # damage, and the attacker heals half of what got through
    HEAL = "heal"  # restore hp, capped at max
    SHIELD = "shield"  # absorb damage until the start of the owner's next turn
    POISON = "poison"  # amount damage at the start of each of the target's next `turns` turns
    STUN = "stun"  # the target skips its next `turns` turns


@dataclass(frozen=True)
class Effect:
    kind: EffectKind
    amount: int = 0
    spread: int = 0
    turns: int = 0


@dataclass(frozen=True)
class Ability:
    name: str
    cost: int
    cooldown: int  # own turns the ability is unavailable after use
    effects: tuple[Effect, ...]


@dataclass(frozen=True)
class HeroSpec:
    name: str
    max_hp: int
    max_energy: int
    energy_regen: int
    crit_percent: int
    abilities: tuple[Ability, ...]

    def ability(self, name: str) -> Ability:
        for ability in self.abilities:
            if ability.name == name:
                return ability
        raise KeyError(f"{self.name} has no ability {name!r}")


def _int(
    data: Mapping[str, Any], key: str, where: str, minimum: int, maximum: int | None = None, default: int | None = None
) -> int:
    if key not in data:
        if default is None:
            raise RosterError(f"{where}.{key}: required")
        return default
    value = data[key]
    if not isinstance(value, int) or isinstance(value, bool):
        raise RosterError(f"{where}.{key}: must be an integer, got {value!r}")
    if value < minimum or (maximum is not None and value > maximum):
        bound = f">= {minimum}" if maximum is None else f"between {minimum} and {maximum}"
        raise RosterError(f"{where}.{key}: must be {bound}, got {value}")
    return value


def _effect(data: Any, where: str) -> Effect:
    if not isinstance(data, Mapping):
        raise RosterError(f"{where}: must be an object")
    try:
        kind = EffectKind(data.get("kind"))
    except ValueError:
        options = ", ".join(k.value for k in EffectKind)
        raise RosterError(f"{where}.kind: must be one of {options}, got {data.get('kind')!r}") from None
    needs_turns = kind in (EffectKind.POISON, EffectKind.STUN)
    return Effect(
        kind=kind,
        amount=_int(
            data, "amount", where, 0 if kind is EffectKind.STUN else 1, default=0 if kind is EffectKind.STUN else None
        ),
        spread=_int(data, "spread", where, 0, default=0),
        turns=_int(data, "turns", where, 1) if needs_turns else 0,
    )


def _ability(data: Any, where: str, max_energy: int) -> Ability:
    if not isinstance(data, Mapping):
        raise RosterError(f"{where}: must be an object")
    name = data.get("name")
    if not isinstance(name, str) or not name.strip():
        raise RosterError(f"{where}.name: must be a non-empty string")
    effects = data.get("effects")
    if not isinstance(effects, list) or not effects:
        raise RosterError(f"{where}.effects: must be a non-empty list")
    return Ability(
        name=name,
        cost=_int(data, "cost", where, 0, max_energy),  # costlier than the pool could never be cast
        cooldown=_int(data, "cooldown", where, 0),
        effects=tuple(_effect(e, f"{where}.effects[{i}]") for i, e in enumerate(effects)),
    )


def _hero(data: Any, where: str) -> HeroSpec:
    if not isinstance(data, Mapping):
        raise RosterError(f"{where}: must be an object")
    name = data.get("name")
    if not isinstance(name, str) or not name.strip():
        raise RosterError(f"{where}.name: must be a non-empty string")
    max_energy = _int(data, "max_energy", where, 0)
    raw_abilities = data.get("abilities")
    if not isinstance(raw_abilities, list) or not raw_abilities:
        raise RosterError(f"{where}.abilities: must be a non-empty list")
    abilities = tuple(_ability(a, f"{where}.abilities[{i}]", max_energy) for i, a in enumerate(raw_abilities))
    names = [a.name for a in abilities]
    if len(set(names)) != len(names):
        raise RosterError(f"{where}.abilities: duplicate ability names in {names}")
    # A free, cooldown-free ability guarantees a legal action every turn, so a
    # hero can never be left with nothing to do (the harness's STUCK outcome).
    if not any(a.cost == 0 and a.cooldown == 0 for a in abilities):
        raise RosterError(f"{where}.abilities: needs at least one ability with cost 0 and cooldown 0")
    return HeroSpec(
        name=name,
        max_hp=_int(data, "max_hp", where, 1),
        max_energy=max_energy,
        energy_regen=_int(data, "energy_regen", where, 0),
        crit_percent=_int(data, "crit_percent", where, 0, 100),
        abilities=abilities,
    )


def roster_from_dict(data: Any) -> dict[str, HeroSpec]:
    """Validate ``{"heroes": [...]}`` into ``{name: HeroSpec}``, preserving order."""
    if not isinstance(data, Mapping) or not isinstance(data.get("heroes"), list) or not data["heroes"]:
        raise RosterError("roster: must be an object with a non-empty 'heroes' list")
    roster: dict[str, HeroSpec] = {}
    for i, raw in enumerate(data["heroes"]):
        hero = _hero(raw, f"heroes[{i}]")
        if hero.name in roster:
            raise RosterError(f"heroes[{i}].name: duplicate hero {hero.name!r}")
        roster[hero.name] = hero
    return roster


@dataclass(frozen=True)
class Ruleset:
    """Heroes plus the global rules that apply to every match."""

    heroes: dict[str, HeroSpec]
    crit_multiplier_percent: int = 150
    second_seat_shield: int = 0  # absorbs the first mover's opener, offsetting their tempo


def ruleset_from_dict(data: Any) -> Ruleset:
    """Validate ``{"rules": {...}, "heroes": [...]}``. ``rules`` is optional."""
    heroes = roster_from_dict(data)
    rules = data.get("rules", {})
    if not isinstance(rules, Mapping):
        raise RosterError("rules: must be an object")
    unknown = set(rules) - {"crit_multiplier_percent", "second_seat_shield"}
    if unknown:
        raise RosterError(f"rules: unknown setting(s) {sorted(unknown)}")
    return Ruleset(
        heroes=heroes,
        crit_multiplier_percent=_int(rules, "crit_multiplier_percent", "rules", 100, default=150),
        second_seat_shield=_int(rules, "second_seat_shield", "rules", 0, default=0),
    )


def _dmg(amount: int, spread: int = 0) -> dict[str, Any]:
    return {"kind": "damage", "amount": amount, "spread": spread}


# Version 2 of the roster, tuned with this harness. Version 1 (the "launch"
# roster in examples/roster_v1_launch.json) had a Knight winning 96% of games
# and a Cleric mirror that never ended; see the README for the full story.
DEFAULT_ROSTER_DATA: dict[str, Any] = {
    "rules": {"crit_multiplier_percent": 150, "second_seat_shield": 2},
    "heroes": [
        {
            "name": "Knight",
            "max_hp": 105,
            "max_energy": 6,
            "energy_regen": 2,
            "crit_percent": 5,
            "abilities": [
                {"name": "Strike", "cost": 0, "cooldown": 0, "effects": [_dmg(9, 3)]},
                {
                    "name": "Shield Bash",
                    "cost": 2,
                    "cooldown": 2,
                    "effects": [{"kind": "shield", "amount": 10}, _dmg(5, 2)],
                },
                {"name": "Cleave", "cost": 4, "cooldown": 1, "effects": [_dmg(14, 6)]},
            ],
        },
        {
            "name": "Rogue",
            "max_hp": 85,
            "max_energy": 6,
            "energy_regen": 3,
            "crit_percent": 22,
            "abilities": [
                {"name": "Stab", "cost": 0, "cooldown": 0, "effects": [_dmg(8, 4)]},
                {
                    "name": "Envenom",
                    "cost": 3,
                    "cooldown": 3,
                    "effects": [_dmg(4, 2), {"kind": "poison", "amount": 5, "turns": 3}],
                },
                {"name": "Backstab", "cost": 5, "cooldown": 1, "effects": [_dmg(15, 8)]},
            ],
        },
        {
            "name": "Mage",
            "max_hp": 80,
            "max_energy": 8,
            "energy_regen": 3,
            "crit_percent": 10,
            "abilities": [
                {"name": "Zap", "cost": 0, "cooldown": 0, "effects": [_dmg(7, 3)]},
                {"name": "Fireball", "cost": 5, "cooldown": 1, "effects": [_dmg(18, 10)]},
                {
                    "name": "Frost Nova",
                    "cost": 4,
                    "cooldown": 4,
                    "effects": [_dmg(6, 2), {"kind": "stun", "turns": 1}],
                },
            ],
        },
        {
            "name": "Cleric",
            "max_hp": 98,
            "max_energy": 8,
            "energy_regen": 3,
            "crit_percent": 5,
            "abilities": [
                {"name": "Smite", "cost": 0, "cooldown": 0, "effects": [_dmg(9, 3)]},
                {"name": "Mend", "cost": 3, "cooldown": 2, "effects": [{"kind": "heal", "amount": 14}]},
                {
                    "name": "Drain Life",
                    "cost": 4,
                    "cooldown": 2,
                    "effects": [{"kind": "drain", "amount": 10, "spread": 4}],
                },
                {"name": "Judgement", "cost": 5, "cooldown": 3, "effects": [_dmg(16, 4)]},
            ],
        },
    ],
}

DEFAULT_RULESET: Ruleset = ruleset_from_dict(DEFAULT_ROSTER_DATA)
