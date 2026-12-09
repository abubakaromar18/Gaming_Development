import copy
import random

import pytest

from simharness.core.duel import (
    DEFAULT_ROSTER_DATA,
    STUNNED,
    DuelGame,
    GreedyAgent,
    RosterError,
    ruleset_from_dict,
)


def hero(name, abilities, max_hp=50, max_energy=6, energy_regen=2, crit_percent=0):
    return {
        "name": name,
        "max_hp": max_hp,
        "max_energy": max_energy,
        "energy_regen": energy_regen,
        "crit_percent": crit_percent,
        "abilities": abilities,
    }


def ability(name, effects, cost=0, cooldown=0):
    return {"name": name, "cost": cost, "cooldown": cooldown, "effects": effects}


HIT = ability("Hit", [{"kind": "damage", "amount": 10}])


def make_game(*heroes, **rules):
    return DuelGame(ruleset_from_dict({"rules": rules, "heroes": list(heroes)}))


@pytest.fixture
def pair():
    """A plain hitter vs a hero with every special effect, no randomness."""
    tricks = hero(
        "Trickster",
        [
            HIT,
            ability("Guard", [{"kind": "shield", "amount": 6}], cost=1),
            ability("Venom", [{"kind": "poison", "amount": 3, "turns": 2}], cost=1),
            ability("Freeze", [{"kind": "stun", "turns": 1}], cost=2, cooldown=2),
            ability("Patch", [{"kind": "heal", "amount": 7}], cost=1),
            ability("Leech", [{"kind": "drain", "amount": 8}], cost=1),
        ],
    )
    return make_game(hero("Brute", [HIT]), tricks)


def start(game, lineup=("Brute", "Trickster")):
    return game.new_match(lineup, random.Random(0))


def test_match_starts_full_hp_half_energy_and_seat_zero_to_act(pair):
    state = start(pair)
    assert [f.hp for f in state.fighters] == [50, 50]
    assert [f.energy for f in state.fighters] == [3, 3]
    assert pair.current_seat(state) == 0
    assert pair.check_invariants(state) == []


def test_damage_then_turn_passes_and_energy_regenerates(pair, rng):
    state = start(pair)
    pair.apply(state, "Hit", rng)
    assert state.fighters[1].hp == 40
    assert state.active == 1
    assert state.fighters[1].energy == 5  # regen at the start of their turn
    assert state.fighters[0].energy == 3  # not yet


def test_shield_absorbs_then_expires_at_owners_next_turn(pair, rng):
    state = start(pair)
    pair.apply(state, "Hit", rng)
    pair.apply(state, "Guard", rng)
    assert state.fighters[1].shield == 6
    pair.apply(state, "Hit", rng)  # 10 damage: 6 absorbed, 4 through
    assert state.fighters[1].hp == 36
    assert state.fighters[1].shield == 0
    pair.apply(state, "Guard", rng)
    pair.apply(state, "Hit", rng)
    pair.apply(state, "Hit", rng)  # Trickster's turn began, so the unused shield expired
    assert state.fighters[1].shield == 0


def test_poison_ticks_at_start_of_victims_turn_then_wears_off(pair, rng):
    state = start(pair, ("Trickster", "Brute"))
    pair.apply(state, "Venom", rng)
    assert state.fighters[1].hp == 47 and state.fighters[1].poison_turns == 1
    pair.apply(state, "Hit", rng)  # Brute hits Trickster
    pair.apply(state, "Hit", rng)  # Trickster hits Brute (10), then poison's last tick (3)
    assert state.fighters[1].hp == 34 and state.fighters[1].poison_turns == 0
    assert state.fighters[1].poison_damage == 0


def test_poison_can_win_the_match_for_the_poisoner(rng):
    game = make_game(
        hero("Viper", [HIT, ability("Venom", [{"kind": "poison", "amount": 5, "turns": 3}])]),
        hero("Victim", [HIT], max_hp=4),
    )
    state = game.new_match(("Viper", "Victim"), rng)
    game.apply(state, "Venom", rng)
    assert game.is_over(state) and game.winner(state) == 0
    assert game.check_invariants(state) == []


def test_stun_skips_exactly_one_turn(pair, rng):
    state = start(pair, ("Trickster", "Brute"))
    pair.apply(state, "Freeze", rng)
    assert pair.legal_actions(state) == [STUNNED]
    pair.apply(state, STUNNED, rng)
    assert state.fighters[1].stunned_turns == 0
    pair.apply(state, "Hit", rng)
    assert pair.legal_actions(state) == ["Hit"]


def test_cooldown_blocks_for_that_many_own_turns(pair, rng):
    state = start(pair, ("Trickster", "Brute"))
    state.fighters[0].energy = 6
    pair.apply(state, "Freeze", rng)
    available = []
    for _ in range(3):
        pair.apply(state, pair.legal_actions(state)[0], rng)  # Brute (stunned first)
        available.append("Freeze" in pair.legal_actions(state))
        state.fighters[0].energy = 6
        pair.apply(state, "Hit", rng)
    assert available == [False, False, True]


def test_costs_are_paid_and_unaffordable_abilities_are_hidden(pair, rng):
    state = start(pair, ("Trickster", "Brute"))
    state.fighters[0].energy = 1
    assert "Freeze" not in pair.legal_actions(state)
    pair.apply(state, "Patch", rng)
    assert state.fighters[0].energy == 0


def test_heal_and_drain_never_exceed_max_hp(pair, rng):
    state = start(pair, ("Trickster", "Brute"))
    pair.apply(state, "Patch", rng)
    assert state.fighters[0].hp == 50
    state.fighters[0].hp = 45
    pair.apply(state, "Hit", rng)  # Brute hits back: 35
    pair.apply(state, "Leech", rng)  # 8 dealt, heals 4
    assert state.fighters[0].hp == 39


def test_crits_multiply_damage(rng):
    game = make_game(
        hero("Ace", [HIT], crit_percent=100), hero("Dummy", [HIT], max_hp=100), crit_multiplier_percent=200
    )
    state = game.new_match(("Ace", "Dummy"), rng)
    game.apply(state, "Hit", rng)
    assert state.fighters[1].hp == 80


def test_second_seat_opening_shield_absorbs_the_opener(rng):
    game = make_game(hero("A", [HIT]), hero("B", [HIT]), second_seat_shield=4)
    state = game.new_match(("A", "B"), rng)
    assert state.fighters[1].shield == 4 and state.fighters[0].shield == 0
    game.apply(state, "Hit", rng)
    assert state.fighters[1].hp == 44


def test_finished_match_rejects_further_moves(rng):
    game = make_game(hero("A", [HIT]), hero("B", [HIT], max_hp=5))
    state = game.new_match(("A", "B"), rng)
    game.apply(state, "Hit", rng)
    assert game.winner(state) == 0 and game.legal_actions(state) == []
    with pytest.raises(ValueError, match="already over"):
        game.apply(state, "Hit", rng)


def test_illegal_action_raises(pair, rng):
    with pytest.raises(ValueError, match="not legal"):
        pair.apply(start(pair), "Guard", rng)


def test_invariant_checker_reports_corrupted_state(pair):
    state = start(pair)
    state.fighters[0].hp = 99
    state.fighters[1].energy = -1
    state.fighters[1].cooldowns["Freeze"] = 7
    problems = pair.check_invariants(state)
    assert any("hp 99 outside 0..50" in p for p in problems)
    assert any("energy -1" in p for p in problems)
    assert any("cooldown Freeze 7 outside 0..2" in p for p in problems)
    state = start(pair)
    state.fighters[1].hp = 0
    assert pair.check_invariants(state) == ["seat 1 is dead but no winner was declared"]


def test_describe_is_readable(pair):
    state = start(pair)
    state.fighters[1].poison_turns, state.fighters[1].poison_damage = 2, 3
    assert pair.describe(state) == "Brute 50/50hp 3en | Trickster 50/50hp 3en (poison 3x2)"


# --- roster validation --------------------------------------------------------


@pytest.mark.parametrize(
    "mutate, message",
    [
        (lambda d: d["heroes"][0].update(max_hp=0), r"heroes\[0\]\.max_hp: must be >= 1"),
        (lambda d: d["heroes"][0].update(crit_percent=150), "crit_percent: must be between 0 and 100"),
        (lambda d: d["heroes"][1].update(name="Knight"), "duplicate hero 'Knight'"),
        (lambda d: d["heroes"][0]["abilities"][1].update(cost=99), r"abilities\[1\]\.cost: must be between 0 and 6"),
        (lambda d: d["heroes"][0]["abilities"][0]["effects"][0].update(kind="laser"), "kind: must be one of"),
        (lambda d: d["heroes"][0]["abilities"].pop(0), "needs at least one ability with cost 0 and cooldown 0"),
        (lambda d: d["heroes"][0]["abilities"][2].update(name="Strike"), "duplicate ability names"),
        (lambda d: d["heroes"][0].update(max_hp="lots"), "must be an integer"),
        (lambda d: d["rules"].update(gravity=2), r"unknown setting\(s\) \['gravity'\]"),
        (lambda d: d.update(heroes=[]), "non-empty 'heroes' list"),
    ],
)
def test_roster_validation_names_the_bad_field(mutate, message):
    data = copy.deepcopy(DEFAULT_ROSTER_DATA)
    mutate(data)
    with pytest.raises(RosterError, match=message):
        ruleset_from_dict(data)


def test_default_roster_loads():
    game = DuelGame()
    assert list(game.entrants()) == ["Knight", "Rogue", "Mage", "Cleric"]
    assert game.action_labels("Mage") == ["Zap", "Fireball", "Frost Nova"]


# --- greedy agent -------------------------------------------------------------


def test_greedy_takes_a_lethal_hit(rng):
    game = make_game(
        hero("Hero", [HIT, ability("Heal", [{"kind": "heal", "amount": 30}], cost=1)], max_hp=50),
        hero("Foe", [HIT], max_hp=10),
    )
    state = game.new_match(("Hero", "Foe"), rng)
    state.fighters[0].hp = 5
    assert GreedyAgent().choose(game, state, game.legal_actions(state), rng) == "Hit"


def test_greedy_heals_when_hurt_and_not_when_full(rng):
    game = make_game(
        hero("Hero", [HIT, ability("Heal", [{"kind": "heal", "amount": 30}], cost=1)], max_hp=50),
        hero("Foe", [HIT], max_hp=100),
    )
    state = game.new_match(("Hero", "Foe"), rng)
    agent = GreedyAgent()
    assert agent.choose(game, state, game.legal_actions(state), rng) == "Hit"
    state.fighters[0].hp = 10
    assert agent.choose(game, state, game.legal_actions(state), rng) == "Heal"


def test_greedy_passes_its_stunned_turn(pair, rng):
    state = start(pair)
    state.fighters[0].stunned_turns = 1
    assert GreedyAgent().choose(pair, state, pair.legal_actions(state), rng) == STUNNED
