using System.Diagnostics;
using System.Text;
using CardGames.Cli;
using CardGames.Core.Klondike;
using CardGames.Core.Randomness;
using CardGames.Core.War;

const string Usage = """
    usage: cardgames <command> [options]

      play   [--seed N] [--draw 1|3] [--redeals N] [--no-color]   interactive Klondike
      demo   [--seed N] [--draw 1|3] [--delay MS] [--no-color]    watch the hint bot play one deal
      stats  [--seed N] [--games N] [--draw 1|3] [--redeals N]    bot win rate over many deals
      war    [--seed N] [--max-rounds N]                          play a game of War

    exit codes: 0 success, 2 bad arguments
    """;

Console.OutputEncoding = Encoding.UTF8;
try
{
    var cli = CliArgs.Parse(args);
    switch (cli.Command)
    {
        case "play":
            cli.Allow("seed", "draw", "redeals", "no-color");
            new PlaySession(cli.Seed(1), KlondikeOptionsFrom(cli), ViewFrom(cli), Console.In, Console.Out).Run();
            return 0;
        case "demo":
            cli.Allow("seed", "draw", "redeals", "delay", "no-color");
            Demo(cli.Seed(1), KlondikeOptionsFrom(cli), ViewFrom(cli), cli.Int("delay", 0, 0, 5000));
            return 0;
        case "stats":
            cli.Allow("seed", "games", "draw", "redeals");
            Stats(cli.Seed(1), cli.Int("games", 500, 1, 1_000_000), KlondikeOptionsFrom(cli));
            return 0;
        case "war":
            cli.Allow("seed", "max-rounds");
            War(cli.Seed(1), cli.Int("max-rounds", 10_000, 1, 10_000_000));
            return 0;
        case "help" or "--help" or "-h":
            Console.WriteLine(Usage);
            return 0;
        default:
            throw new UsageException($"Unknown command '{cli.Command}'.");
    }
}
catch (UsageException ex)
{
    Console.Error.WriteLine($"error: {ex.Message}\n");
    Console.Error.WriteLine(Usage);
    return 2;
}

static KlondikeOptions KlondikeOptionsFrom(CliArgs cli)
{
    var draw = cli.Int("draw", 1, 1, 3);
    if (draw == 2)
    {
        throw new UsageException("--draw must be 1 or 3.");
    }
    return new KlondikeOptions
    {
        DrawCount = draw,
        RecycleLimit = cli.Flag("redeals") ? cli.Int("redeals", 0, 0, 1000) : null,
    };
}

static KlondikeView ViewFrom(CliArgs cli) => new(color: !cli.Flag("no-color") && !Console.IsOutputRedirected);

static void Demo(ulong seed, KlondikeOptions options, KlondikeView view, int delayMs)
{
    var game = KlondikeGame.Deal(new Pcg32(seed), options);
    var title = $"Klondike demo  draw {options.DrawCount}  deal #{seed}";
    Console.Write(view.Render(game, title));
    var result = KlondikeBot.Play(game, onAction: move =>
    {
        // The demo has no real clock: each action counts as one simulated second.
        game.Update(1.0);
        Console.WriteLine($"\n  bot: {move}\n");
        Console.Write(view.Render(game, title));
        if (delayMs > 0)
        {
            Thread.Sleep(delayMs);
        }
    });
    Console.WriteLine();
    Console.Write(view.Render(game, title));
    Console.WriteLine($"\n  {(result.Won ? "Won" : "Stopped")}: {result.StopReason} after {result.Actions} actions, score {result.Score}.");
}

static void Stats(ulong firstSeed, int games, KlondikeOptions options)
{
    var watch = Stopwatch.StartNew();
    var wins = 0;
    long actions = 0;
    var reasons = new SortedDictionary<string, int>(StringComparer.Ordinal);
    for (var i = 0; i < games; i++)
    {
        var game = KlondikeGame.Deal(new Pcg32(firstSeed + (ulong)i), options);
        var result = KlondikeBot.Play(game);
        wins += result.Won ? 1 : 0;
        actions += result.Actions;
        reasons[result.StopReason] = reasons.GetValueOrDefault(result.StopReason) + 1;
    }
    watch.Stop();

    Console.WriteLine($"Greedy hint bot, draw {options.DrawCount}, {games} deals from seed {firstSeed}:");
    Console.WriteLine($"  won {wins} ({100.0 * wins / games:F1}%), {actions / (double)games:F0} actions per game");
    foreach (var (reason, count) in reasons)
    {
        Console.WriteLine($"  {reason,-32} {count,6}");
    }
    Console.WriteLine($"  {watch.Elapsed.TotalMilliseconds / games:F2} ms per game ({watch.Elapsed.TotalSeconds:F2} s total)");
}

static void War(ulong seed, int maxRounds)
{
    var game = new WarGame(new Pcg32(seed));
    var wars = 0;
    var biggestPot = 0;
    while (game.Winner is null && game.Rounds < maxRounds)
    {
        var round = game.PlayRound();
        wars += round.Wars;
        biggestPot = Math.Max(biggestPot, round.PotSize);
        if (game.Rounds <= 10 || round.Wars > 1)
        {
            var war = round.Wars > 0 ? $"  after {round.Wars} war(s), pot {round.PotSize}" : "";
            Console.WriteLine($"  round {game.Rounds,5}: {round.DecidingA,-3} vs {round.DecidingB,-3} → {round.Winner} ({game.HandA.Count}-{game.HandB.Count}){war}");
        }
    }
    var outcome = game.Winner is { } winner ? $"Player {winner} wins" : "No winner";
    Console.WriteLine($"{outcome} after {game.Rounds} rounds, {wars} wars, biggest pot {biggestPot} cards.");
}
