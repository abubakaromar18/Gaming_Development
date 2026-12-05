import random

import pytest

from connectfour.core import (
    BoardConfig,
    ConfigError,
    Disc,
    Game,
    HumanPlayer,
    NegamaxPlayer,
    Player,
    RandomPlayer,
    evaluate,
)
from connectfour.core.players import WIN_SCORE


def test_all_players_satisfy_the_protocol(rng):
    for player in (HumanPlayer(), RandomPlayer(rng), NegamaxPlayer(2, rng)):
        assert isinstance(player, Player)


def test_human_player_waits_until_input_arrives(game):
    human = HumanPlayer()
    assert human.choose_move(game) is None
    human.submit(2)
    human.submit(5)
    assert human.has_pending
    assert human.choose_move(game) == 2
    assert human.choose_move(game) == 5
    assert human.choose_move(game) is None


def test_human_clear_drops_queued_input(game):
    human = HumanPlayer()
    human.submit(1)
    human.clear()
    assert human.choose_move(game) is None


def test_random_player_only_picks_legal_columns(rng):
    game = Game.from_moves("111111")  # column 1 full
    player = RandomPlayer(rng)
    picks = {player.choose_move(game) for _ in range(200)}
    assert 0 not in picks
    assert picks == set(range(1, 7))


def test_random_player_is_reproducible_from_seed(game):
    a = RandomPlayer(random.Random(5))
    b = RandomPlayer(random.Random(5))
    assert [a.choose_move(game) for _ in range(20)] == [b.choose_move(game) for _ in range(20)]


@pytest.mark.parametrize("depth", [0, 13])
def test_ai_depth_is_validated(rng, depth):
    with pytest.raises(ConfigError):
        NegamaxPlayer(depth, rng)


@pytest.mark.parametrize("depth", [1, 2, 4])
def test_ai_takes_an_immediate_win(rng, depth):
    # RED has three in column 1 and it is RED's turn.
    game = Game.from_moves("121213")
    assert NegamaxPlayer(depth, rng).choose_move(game) == 0


@pytest.mark.parametrize("depth", [2, 4])
def test_ai_blocks_an_immediate_loss(rng, depth):
    # RED threatens 1-2-3 along the bottom; YELLOW to move must block column 4.
    game = Game.from_moves("15263")
    assert game.to_move is Disc.YELLOW
    assert NegamaxPlayer(depth, rng).choose_move(game) == 3


def test_ai_prefers_the_faster_win(rng):
    # RED can win now in column 1, or later elsewhere; the score reflects ply 7.
    game = Game.from_moves("121213")
    result = NegamaxPlayer(4, rng).search(game)
    assert result.best_moves == (0,)
    assert result.score == WIN_SCORE - 7


def test_ai_sees_a_forced_win_two_moves_ahead(rng):
    # RED has an open-ended two (columns 3-4) with both ends free: playing
    # 2 or 5 makes an unstoppable double threat.
    game = Game.from_moves("3344")
    result = NegamaxPlayer(4, rng).search(game)
    assert result.score > WIN_SCORE // 2
    assert set(result.best_moves) <= {1, 4}


def test_ai_search_does_not_mutate_the_game(rng):
    game = Game.from_moves("4453")
    before = (game.board.flat(), game.ply, game.to_move)
    NegamaxPlayer(4, rng).search(game)
    assert (game.board.flat(), game.ply, game.to_move) == before


def test_ai_is_deterministic_for_a_seed():
    def play(seed):
        game = Game()
        players = {d: NegamaxPlayer(3, random.Random(f"{seed}{d.name}")) for d in Disc}
        while not game.is_over:
            game.play(players[game.to_move].choose_move(game.copy()))
        return game.move_string()

    assert play(9) == play(9)


def test_ai_proves_connect_three_on_4x4_is_a_first_player_win(small_config, rng):
    # Heuristic scores never come near WIN_SCORE, so a score that high is a
    # proof: the first player has a forced win at Connect Three on 4x4.
    result = NegamaxPlayer(12, rng).search(Game(small_config))
    assert result.score > WIN_SCORE // 2


def test_alpha_beta_searches_far_fewer_nodes_than_the_full_tree(rng):
    result = NegamaxPlayer(5, rng).search(Game())
    full_tree = sum(7**d for d in range(1, 5))  # nodes below the root moves
    assert result.nodes < full_tree / 2


def test_ai_beats_random_player_consistently():
    wins = 0
    for seed in range(10):
        game = Game()
        players = {
            Disc.RED: NegamaxPlayer(3, random.Random(seed)),
            Disc.YELLOW: RandomPlayer(random.Random(seed + 100)),
        }
        while not game.is_over:
            game.play(players[game.to_move].choose_move(game.copy()))
        wins += game.outcome.winner is Disc.RED
    assert wins == 10


def test_evaluate_favours_the_side_with_threats():
    board = Game.from_moves("15263").board  # RED has three along the bottom
    assert evaluate(board, Disc.RED) > 0
    assert evaluate(board, Disc.YELLOW) < 0
    assert evaluate(Game().board, Disc.RED) == 0


def test_evaluate_rewards_centre_control():
    centre = Game.from_moves("4").board
    edge = Game.from_moves("1").board
    assert evaluate(centre, Disc.RED) > evaluate(edge, Disc.RED)


def test_evaluate_handles_even_width_and_small_connect():
    board = Game(BoardConfig(columns=4, rows=3, connect=2)).board
    board.drop(0, Disc.RED)
    assert evaluate(board, Disc.RED) > 0
