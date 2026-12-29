using System.Globalization;
using DayNight.Desktop;

// Usage: DayNightCycle [seed] [start hour]
// The seed picks the landscape and the lamp timings; the default start is just before dawn.
var seed = (ulong)Environment.TickCount64;
var startHour = 5.0;
if (args.Length > 0 && !ulong.TryParse(args[0], NumberStyles.None, CultureInfo.InvariantCulture, out seed))
{
    Console.Error.WriteLine($"Seed must be a non-negative integer, got '{args[0]}'.");
    return 1;
}
if (args.Length > 1 && (!double.TryParse(args[1], NumberStyles.Float, CultureInfo.InvariantCulture, out startHour) || startHour < 0 || startHour >= 24))
{
    Console.Error.WriteLine($"Start hour must be a number in [0, 24), got '{args[1]}'.");
    return 1;
}

using var game = new DayNightGame(seed, startHour);
game.Run();
return 0;
