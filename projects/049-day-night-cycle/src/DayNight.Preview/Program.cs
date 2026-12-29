using System.Globalization;
using DayNight.Core.Rendering;
using DayNight.Core.Simulation;
using DayNight.Preview;

// Usage: DayNightPreview [--out file.png] [--seed N] [--width W] [--height H] [--ungraded]
// Renders the same landscape at eight times of day into a 4×2 contact sheet.
var options = new Dictionary<string, string>(StringComparer.Ordinal);
var ungraded = false;
for (var i = 0; i < args.Length; i++)
{
    if (args[i] == "--ungraded")
    {
        ungraded = true;
    }
    else if (args[i].StartsWith("--", StringComparison.Ordinal) && i + 1 < args.Length)
    {
        options[args[i][2..]] = args[++i];
    }
    else
    {
        Console.Error.WriteLine($"Unexpected argument '{args[i]}'.");
        return 2;
    }
}

try
{
    var output = options.GetValueOrDefault("out", "day-night-sheet.png");
    var seed = ulong.Parse(options.GetValueOrDefault("seed", "7"), CultureInfo.InvariantCulture);
    var panelWidth = int.Parse(options.GetValueOrDefault("width", "480"), CultureInfo.InvariantCulture);
    var panelHeight = int.Parse(options.GetValueOrDefault("height", "270"), CultureInfo.InvariantCulture);
    if (panelWidth < 16 || panelHeight < 16)
    {
        throw new FormatException("Panels must be at least 16×16 pixels.");
    }

    double[] hours = { 0.0, 5.5, 6.3, 9.0, 12.25, 17.7, 18.6, 20.0 };
    const int Columns = 4;
    var rows = (hours.Length + Columns - 1) / Columns;
    var canvas = new SoftwareCanvas(panelWidth * Columns, panelHeight * rows)
    {
        ClipWidth = panelWidth,
        ClipHeight = panelHeight,
    };
    var composer = new SceneComposer(canvas) { GradingEnabled = !ungraded };

    // One world for every panel: SkipTo runs the clock forward and settles the lamps, so each
    // panel shows what the game would show at that time.
    var world = DayNightWorld.Create(seed, startHour: 0);
    for (var i = 0; i < hours.Length; i++)
    {
        world.SkipTo(hours[i]);
        canvas.OriginX = i % Columns * panelWidth;
        canvas.OriginY = i / Columns * panelHeight;
        composer.Draw(world, panelWidth, panelHeight);
        Console.WriteLine(string.Create(CultureInfo.InvariantCulture,
            $"{hours[i],5:00.00}h  {world.Phase,-5}  ambient {world.Atmosphere.Ambient.Luminance:0.000}  lamps {world.Lamps.LitCount}/{world.Lamps.Count}"));
    }

    using (var file = File.Create(output))
    {
        PngWriter.Write(file, canvas.Width, canvas.Height, canvas.Pixels);
    }
    Console.WriteLine($"Wrote {output} ({canvas.Width}×{canvas.Height}).");
    return 0;
}
catch (Exception ex) when (ex is FormatException or OverflowException or IOException or UnauthorizedAccessException)
{
    Console.Error.WriteLine(ex.Message);
    return 1;
}
