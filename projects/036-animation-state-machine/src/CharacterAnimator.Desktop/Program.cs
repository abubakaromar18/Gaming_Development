using System.Globalization;
using CharacterAnimator.Desktop;

// Usage: CharacterAnimator [seed]
// The seed drives only the dust and how long the fighter waits before it fidgets.
var seed = Environment.TickCount;
if (args.Length > 0 && !int.TryParse(args[0], NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out seed))
{
    Console.Error.WriteLine($"Seed must be an integer, got '{args[0]}'.");
    return 1;
}

using var game = new AnimatorGame(seed);
game.Run();
return 0;
