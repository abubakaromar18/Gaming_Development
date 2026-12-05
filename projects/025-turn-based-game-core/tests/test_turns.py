import random

import pytest

from connectfour.core import (
    ConfigError,
    Disc,
    EndReason,
    Game,
    GameEnded,
    GameError,
    GameOverError,
    HumanPlayer,
    IllegalMoveError,
    MovePlayed,
    MoveRejected,
    MovesUndone,
    NegamaxPlayer,
    RandomPlayer,
    TimeoutPolicy,
    TurnConfig,
    TurnManager,
    TurnStarted,
    TurnTimedOut,
)


def hot_seat(game=None, config=None, seed=0):
    red, yellow = HumanPlayer("Ann"), HumanPlayer("Bo")
    manager = TurnManager(game or Game(), {Disc.RED: red, Disc.YELLOW: yellow}, random.Random(seed), config)
    return manager, red, yellow


def test_needs_a_player_for_every_seat(rng):
    with pytest.raises(ConfigError, match="YELLOW"):
        TurnManager(Game(), {Disc.RED: HumanPlayer()}, rng)


def test_rejects_seats_that_are_not_players(rng):
    with pytest.raises(ConfigError, match="not a Player"):
        TurnManager(Game(), {Disc.RED: HumanPlayer(), Disc.YELLOW: object()}, rng)


@pytest.mark.parametrize("limit", [0, -1.5])
def test_turn_config_requires_positive_limit(limit):
    with pytest.raises(ConfigError):
        TurnConfig(time_limit=limit)


def test_start_announces_first_turn_once():
    manager, *_ = hot_seat()
    assert manager.start() == [TurnStarted(Disc.RED, 0, "Ann")]
    with pytest.raises(GameError):
        manager.start()


def test_first_update_starts_implicitly():
    manager, red, _ = hot_seat()
    red.submit(3)
    events = manager.update(0.016)
    assert isinstance(events[0], TurnStarted)
    assert isinstance(events[1], MovePlayed)
    assert events[2] == TurnStarted(Disc.YELLOW, 1, "Bo")


def test_waits_while_the_human_has_not_chosen():
    manager, *_ = hot_seat()
    manager.start()
    for _ in range(100):
        assert manager.update(1 / 60) == []
    assert manager.game.ply == 0
    assert manager.turn_elapsed == pytest.approx(100 / 60)


def test_only_the_current_seat_is_polled():
    manager, red, yellow = hot_seat()
    yellow.submit(0)  # early click during RED's turn
    manager.update(0.1)
    assert manager.game.ply == 0
    red.submit(3)
    manager.update(0.1)
    manager.update(0.1)  # YELLOW's queued click is used on YELLOW's turn
    assert manager.game.move_string() == "41"


def test_one_move_per_update_even_when_both_seats_are_instant(rng):
    players = {Disc.RED: RandomPlayer(random.Random(1)), Disc.YELLOW: RandomPlayer(random.Random(2))}
    manager = TurnManager(Game(), players, rng)
    for expected_ply in range(1, 6):
        manager.update(0.0)
        assert manager.game.ply == expected_ply


def test_illegal_input_is_reported_and_the_turn_continues():
    manager, red, _ = hot_seat()
    red.submit(42)
    events = manager.update(0.1)
    assert isinstance(events[-1], MoveRejected)
    assert events[-1].disc is Disc.RED
    assert manager.current_disc is Disc.RED
    red.submit(2)
    manager.update(0.1)
    assert manager.game.move_string() == "3"


def test_win_emits_game_ended_and_further_updates_are_quiet():
    manager, red, yellow = hot_seat()
    for column in (0, 1, 0, 1, 0, 1, 0):
        (red if manager.current_disc is Disc.RED else yellow).submit(column)
        events = manager.update(0.1)
    assert isinstance(events[-1], GameEnded)
    assert events[-1].outcome.winner is Disc.RED
    assert manager.is_over
    assert manager.update(1.0) == []


def test_listeners_see_every_event_and_can_unsubscribe():
    manager, red, _ = hot_seat()
    seen = []
    unsubscribe = manager.subscribe(seen.append)
    red.submit(3)
    returned = manager.update(0.1)
    assert seen == returned
    unsubscribe()
    unsubscribe()  # idempotent
    manager.players[Disc.YELLOW].submit(3)
    manager.update(0.1)
    assert len(seen) == len(returned)


def test_time_remaining_counts_down_and_resets_each_turn():
    manager, red, _ = hot_seat(config=TurnConfig(time_limit=10))
    manager.update(4.0)
    assert manager.time_remaining == pytest.approx(6.0)
    red.submit(3)
    manager.update(1.0)
    assert manager.time_remaining == pytest.approx(10.0)
    assert hot_seat()[0].time_remaining is None


def test_timeout_random_move_policy_plays_for_the_idle_player():
    manager, *_ = hot_seat(config=TurnConfig(time_limit=5, timeout_policy=TimeoutPolicy.RANDOM_MOVE))
    manager.update(4.9)
    assert manager.game.ply == 0
    events = manager.update(0.2)
    kinds = [type(e) for e in events]
    assert kinds == [TurnTimedOut, MovePlayed, TurnStarted]
    assert events[1].forced
    assert manager.game.ply == 1


def test_timeout_random_move_is_reproducible_from_seed():
    def first_forced(seed):
        manager, *_ = hot_seat(config=TurnConfig(time_limit=1), seed=seed)
        manager.update(2.0)
        return manager.game.move_string()

    assert first_forced(3) == first_forced(3)


def test_timeout_forfeit_policy_ends_the_game():
    manager, red, _ = hot_seat(config=TurnConfig(time_limit=5, timeout_policy=TimeoutPolicy.FORFEIT))
    red.submit(3)
    manager.update(1.0)
    events = manager.update(5.0)  # YELLOW idles
    assert isinstance(events[-1], GameEnded)
    assert events[-1].outcome.reason is EndReason.TIMEOUT
    assert events[-1].outcome.winner is Disc.RED
    with pytest.raises(GameOverError):
        manager.takeback(Disc.RED)


def test_a_move_on_the_last_frame_beats_the_clock():
    manager, red, _ = hot_seat(config=TurnConfig(time_limit=5, timeout_policy=TimeoutPolicy.FORFEIT))
    red.submit(3)
    events = manager.update(6.0)
    assert not any(isinstance(e, TurnTimedOut) for e in events)


def test_resign_on_either_turn():
    manager, *_ = hot_seat()
    manager.start()
    events = manager.resign(Disc.YELLOW)  # resigning while it's RED's turn is allowed
    assert events[-1].outcome.reason is EndReason.RESIGN
    assert events[-1].outcome.winner is Disc.RED


def test_takeback_against_an_ai_undoes_the_reply_too(rng):
    human = HumanPlayer()
    manager = TurnManager(Game(), {Disc.RED: human, Disc.YELLOW: NegamaxPlayer(2, rng)}, rng)
    human.submit(3)
    manager.update(0.1)
    manager.update(0.1)  # AI replies
    assert manager.game.ply == 2
    events = manager.takeback(Disc.RED)
    assert isinstance(events[0], MovesUndone)
    assert len(events[0].records) == 2
    assert events[-1] == TurnStarted(Disc.RED, 0, human.name)
    assert manager.game.ply == 0


def test_takeback_in_hot_seat_undoes_one_ply_and_clears_queued_clicks():
    manager, red, yellow = hot_seat()
    red.submit(3)
    manager.update(0.1)
    yellow.submit(4)
    red.submit(0)  # stale click that must not replay after the takeback
    manager.update(0.1)
    events = manager.takeback(Disc.YELLOW)  # YELLOW wants their move back
    assert len(events[0].records) == 1
    assert manager.game.move_string() == "4"
    assert not red.has_pending


def test_takeback_requires_history():
    manager, *_ = hot_seat()
    with pytest.raises(IllegalMoveError):
        manager.takeback(Disc.RED)


def test_takeback_after_a_connect_win_reopens_the_game():
    manager, red, yellow = hot_seat()
    for column in (0, 1, 0, 1, 0, 1, 0):
        (red if manager.current_disc is Disc.RED else yellow).submit(column)
        manager.update(0.1)
    assert manager.is_over
    manager.takeback(Disc.RED)
    assert not manager.is_over
    assert manager.current_disc is Disc.RED


def test_negative_dt_is_rejected():
    manager, *_ = hot_seat()
    with pytest.raises(ValueError):
        manager.update(-0.1)


def test_starting_from_a_finished_game_reports_the_result():
    manager, *_ = hot_seat(game=Game.from_moves("1213141"))
    events = manager.start()
    assert len(events) == 1 and isinstance(events[0], GameEnded)


def test_ai_vs_ai_replays_identically_from_the_same_seed():
    def run(seed):
        players = {
            Disc.RED: NegamaxPlayer(3, random.Random(f"{seed}R")),
            Disc.YELLOW: NegamaxPlayer(3, random.Random(f"{seed}Y")),
        }
        manager = TurnManager(Game(), players, random.Random(seed))
        log = []
        manager.subscribe(log.append)
        while not manager.is_over:
            manager.update(1 / 60)
        return manager.game.move_string(), log

    assert run(11) == run(11)


def test_players_receive_a_copy_and_cannot_cheat(rng):
    class Cheater:
        name = "Cheater"

        def choose_move(self, game):
            game.play(0)  # tries to sneak in an extra move
            return 1

    manager = TurnManager(Game(), {Disc.RED: Cheater(), Disc.YELLOW: HumanPlayer()}, rng)
    manager.update(0.1)
    assert manager.game.move_string() == "2"
