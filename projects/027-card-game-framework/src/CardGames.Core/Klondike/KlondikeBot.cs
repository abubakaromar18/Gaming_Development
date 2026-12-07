namespace CardGames.Core.Klondike;

/// <summary>How a bot game ended.</summary>
public sealed record BotResult(bool Won, int Actions, int Score, string StopReason);

/// <summary>
/// Plays a game by always taking <see cref="KlondikeGame.Hint"/>. It is the demo mode's
/// "watch it play" and the measuring stick for how often greedy play wins a deal.
/// </summary>
public static class KlondikeBot
{
    /// <param name="onAction">Called after each action (rendering, logging). Optional.</param>
    public static BotResult Play(KlondikeGame game, int maxActions = 5000, Action<KlondikeMove>? onAction = null)
    {
        ArgumentNullException.ThrowIfNull(game);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(maxActions);

        var actions = 0;
        var drawsWithoutProgress = 0;
        while (!game.IsWon)
        {
            if (actions >= maxActions)
            {
                return new BotResult(false, actions, game.Score, "action limit reached");
            }
            if (game.StartAutoComplete())
            {
                // Every remaining card is visible: let auto-complete finish, one interval at a time.
                while (game.IsAutoCompleting)
                {
                    game.Update(game.Options.AutoCompleteInterval);
                }
                // Only a hand-built position whose columns are not proper runs can stall here.
                return game.IsWon
                    ? new BotResult(true, actions, game.Score, "won")
                    : new BotResult(false, actions, game.Score, "auto-complete stalled");
            }

            if (game.Hint() is not { } move)
            {
                return new BotResult(false, actions, game.Score, "no useful moves");
            }

            if (move.Kind == KlondikeMoveKind.Transfer)
            {
                drawsWithoutProgress = 0;
            }
            else if (++drawsWithoutProgress > game.Stock.Count + game.Waste.Count + 2)
            {
                // A full trip through the stock changed nothing: the next trip would be identical.
                return new BotResult(false, actions, game.Score, "stock cycled without progress");
            }

            var result = game.Apply(move);
            if (!result.Succeeded)
            {
                throw new InvalidOperationException($"Hint suggested an illegal move ({move}): {result.Message}");
            }
            actions++;
            onAction?.Invoke(move);
        }
        return new BotResult(true, actions, game.Score, "won");
    }
}
