using System.Diagnostics;
using CardGames.Core.Klondike;
using CardGames.Core.Piles;
using CardGames.Core.Randomness;

namespace CardGames.Cli;

/// <summary>
/// The interactive game loop. It owns the only real clock in the program: elapsed wall time
/// between inputs is passed to <see cref="KlondikeGame.Update"/> as dt.
/// </summary>
internal sealed class PlaySession
{
    private const string Help = """
          d  (or Enter)    draw from the stock / recycle the waste
          w t3             move the waste card to column 3
          t1 t4 3          move 3 cards from column 1 to column 4
          t2 f             send the top of column 2 to its foundation
          t5               "double-click": best move for that pile
          h                hint        u / r   undo / redo
          c                auto-complete (once every card is face up)
          n                new deal    q       quit
        """;

    private readonly KlondikeOptions _options;
    private readonly KlondikeView _view;
    private readonly TextReader _input;
    private readonly TextWriter _output;
    private ulong _seed;
    private KlondikeGame _game;

    public PlaySession(ulong seed, KlondikeOptions options, KlondikeView view, TextReader input, TextWriter output)
    {
        _seed = seed;
        _options = options;
        _view = view;
        _input = input;
        _output = output;
        _game = KlondikeGame.Deal(new Pcg32(seed), options);
    }

    public void Run()
    {
        var clock = Stopwatch.StartNew();
        var message = "Type ? for help.";
        while (true)
        {
            _output.Write(_view.Render(_game, Title()));
            _output.WriteLine();
            _output.WriteLine($"  {message}");
            if (_game.IsWon)
            {
                _output.WriteLine("  You won! n = new deal, u = undo, q = quit.");
            }
            else if (_game.CanAutoComplete)
            {
                _output.WriteLine("  Every card is face up: press c to auto-complete.");
            }
            _output.Write("> ");

            var line = _input.ReadLine();
            _game.Update(clock.Elapsed.TotalSeconds);
            clock.Restart();
            if (line is null || line.Trim() is "q" or "quit")
            {
                return;
            }
            message = Handle(line.Trim().ToLowerInvariant());
        }
    }

    private string Title() => $"Klondike  draw {_options.DrawCount}  deal #{_seed}";

    private string Handle(string line)
    {
        var words = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        switch (words.Length == 0 ? "d" : words[0])
        {
            case "d" or "draw":
                return Report(_game.Draw());
            case "u" or "undo":
                return _game.Undo() ? "Undone." : "Nothing to undo.";
            case "r" or "redo":
                return _game.Redo() ? "Redone." : "Nothing to redo.";
            case "h" or "hint":
                return _game.Hint() is { } hint ? $"Hint: {hint}" : "No useful moves left. Try undo or a new deal.";
            case "c":
                return AutoComplete();
            case "n" or "new":
                _seed++;
                _game = KlondikeGame.Deal(new Pcg32(_seed), _options);
                return $"New deal #{_seed}.";
            case "?" or "help":
                return "Commands:\n" + Help;
        }

        if (!KlondikePiles.TryParse(words[0], out var from))
        {
            return $"Unknown command '{words[0]}'. Type ? for help.";
        }
        if (words.Length == 1)
        {
            return Report(_game.AutoMove(from));
        }
        if (words[1] == "f")
        {
            return Report(ToAnyFoundation(from));
        }
        if (!KlondikePiles.TryParse(words[1], out var to))
        {
            return $"Unknown pile '{words[1]}'. Piles are s, w, f1-f4, t1-t7.";
        }
        var count = 1;
        if (words.Length > 2 && (!int.TryParse(words[2], out count) || count < 1))
        {
            return "The card count must be a positive number.";
        }
        return Report(_game.Move(from, to, count));
    }

    private MoveResult ToAnyFoundation(PileId from)
    {
        var last = MoveResult.Rejected("No foundation takes that card.");
        foreach (var foundation in KlondikePiles.Foundations)
        {
            last = _game.Move(from, foundation);
            if (last.Succeeded)
            {
                return last;
            }
        }
        return last;
    }

    private string AutoComplete()
    {
        if (!_game.StartAutoComplete())
        {
            return "Auto-complete needs an empty stock and waste and every card face up.";
        }
        // Animate: real time drives the game's accumulator, one frame every 16 ms.
        var frame = Stopwatch.StartNew();
        while (_game.IsAutoCompleting)
        {
            Thread.Sleep(16);
            _game.Update(frame.Elapsed.TotalSeconds);
            frame.Restart();
            _output.Write("\u001b[H\u001b[2J");
            _output.Write(_view.Render(_game, Title()));
        }
        return _game.IsWon ? "Auto-complete finished." : "Auto-complete stopped.";
    }

    private static string Report(MoveResult result) => result.Succeeded ? $"Played: {result.Message}" : $"Not allowed: {result.Message}";
}
