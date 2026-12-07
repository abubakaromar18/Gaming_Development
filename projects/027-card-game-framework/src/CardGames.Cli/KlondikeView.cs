using System.Text;
using CardGames.Core.Cards;
using CardGames.Core.Klondike;
using CardGames.Core.Piles;

namespace CardGames.Cli;

/// <summary>
/// Draws a Klondike position as text. It only reads the game through its read-only piles
/// and counters, so swapping it for a MonoGame or web renderer would not touch the rules.
/// </summary>
internal sealed class KlondikeView
{
    private const int CellWidth = 5;
    private readonly bool _color;

    public KlondikeView(bool color) => _color = color;

    public string Render(KlondikeGame game, string title)
    {
        var text = new StringBuilder();
        var time = TimeSpan.FromSeconds(game.ElapsedSeconds);
        text.AppendLine($" {title,-34} score {game.Score,4}   moves {game.Moves,4}   time {(int)time.TotalMinutes:00}:{time.Seconds:00}");
        text.AppendLine();

        // Top row: stock, waste (fanned when drawing three), gap, four foundations.
        var stock = game.Stock.IsEmpty ? Cell("--") : Cell("##");
        var wasteCards = game.Waste.Skip(Math.Max(0, game.Waste.Count - game.Options.DrawCount)).ToList();
        var waste = wasteCards.Count == 0 ? Cell("--") : string.Concat(wasteCards.Select(c => Cell(c)));
        var wastePad = new string(' ', CellWidth * 3 - VisibleWidth(wasteCards.Count == 0 ? 1 : wasteCards.Count));
        text.Append("  ").Append(stock).Append(' ').Append(waste).Append(wastePad).Append("     ");
        for (var i = 0; i < KlondikePiles.FoundationCount; i++)
        {
            text.Append(game.Foundation(i).Top is { } top ? Cell(top) : Cell("--"));
        }
        text.AppendLine();
        text.AppendLine("  s     w                   f1   f2   f3   f4");
        text.AppendLine();

        text.Append("  ");
        for (var i = 0; i < KlondikePiles.TableauCount; i++)
        {
            text.Append($"t{i + 1}".PadRight(CellWidth));
        }
        text.AppendLine();

        var depth = Enumerable.Range(0, KlondikePiles.TableauCount).Max(i => game.Column(i).Count);
        for (var row = 0; row < Math.Max(1, depth); row++)
        {
            text.Append("  ");
            for (var i = 0; i < KlondikePiles.TableauCount; i++)
            {
                var column = game.Column(i);
                text.Append(row < column.Count ? Cell(column[row]) : row == 0 ? Cell("..") : Cell(""));
            }
            text.AppendLine();
        }

        var recycles = game.Options.RecycleLimit is int limit ? $"{limit - game.Recycles} redeals left" : "unlimited redeals";
        text.AppendLine($"  stock {game.Stock.Count}  waste {game.Waste.Count}  {recycles}");
        return text.ToString();
    }

    private static int VisibleWidth(int cells) => cells * CellWidth;

    private string Cell(PileCard card) => card.FaceUp ? Cell(card.Card) : Cell("##");

    private string Cell(Card card)
    {
        var rank = card.Rank switch
        {
            Rank.Ace => "A",
            Rank.Ten => "10",
            Rank.Jack => "J",
            Rank.Queen => "Q",
            Rank.King => "K",
            _ => ((int)card.Rank).ToString(),
        };
        var suit = card.Suit switch
        {
            Suit.Clubs => "♣",
            Suit.Diamonds => "♦",
            Suit.Hearts => "♥",
            _ => "♠",
        };
        var label = (rank + suit).PadRight(CellWidth);
        return _color && card.Color == CardColor.Red ? $"\u001b[31m{label}\u001b[0m" : label;
    }

    private static string Cell(string text) => text.PadRight(CellWidth);
}
