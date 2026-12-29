using DayNight.Core.Colors;
using DayNight.Core.Randomness;

namespace DayNight.Core.World;

/// <summary>A point in the night sky. Positions are fractions of the sky's width and height.</summary>
public readonly record struct Star(float X, float Y, float Size, float Brightness, float TwinklePhase, float TwinkleRate);

/// <summary>
/// One silhouette band of hills. <see cref="Heights"/> are 0..1 samples across the screen;
/// <see cref="Haze"/> is how much the band fades into the horizon sky color with distance.
/// </summary>
public sealed record HillLayer(float BaseY, float Amplitude, LinearColor Albedo, float Haze, IReadOnlyList<float> Heights)
{
    /// <summary>Top of the hill at <paramref name="x"/> (0..1 across), as a fraction of screen height.</summary>
    public float TopAt(float x)
    {
        var f = Math.Clamp(x, 0f, 1f) * (Heights.Count - 1);
        var i = Math.Min((int)f, Heights.Count - 2);
        var h = Heights[i] + (Heights[i + 1] - Heights[i]) * (f - i);
        return BaseY - Amplitude * h;
    }
}

/// <summary>A house on the nearest hill. Size and position are fractions of the screen.</summary>
public sealed record House(float X, float Width, float Height, float RoofHeight, LinearColor Wall, LinearColor Roof, IReadOnlyList<int> WindowLamps);

public enum LampKind
{
    Window,
    StreetLamp,
}

/// <summary>
/// Something that lights up at night. <see cref="OnThreshold"/> is the lamp's own ambient
/// luminance trigger, jittered per lamp so a village does not switch on in a single frame.
/// </summary>
public sealed record LampSpec(LampKind Kind, float X, float Y, LinearColor Light, float OnThreshold);

/// <summary>
/// The procedurally generated scene: stars, three hill layers, a row of houses and some street
/// lamps. Generated once from a seeded <see cref="Rng"/>; the same seed always gives the same
/// landscape. Lamp positions are resolved here, so the renderer only reads them.
/// </summary>
public sealed class Landscape
{
    public const int StarCount = 180;
    public const int HillSamples = 65;

    private Landscape(IReadOnlyList<Star> stars, IReadOnlyList<HillLayer> hills, IReadOnlyList<House> houses, IReadOnlyList<LampSpec> lamps)
    {
        Stars = stars;
        Hills = hills;
        Houses = houses;
        Lamps = lamps;
    }

    public IReadOnlyList<Star> Stars { get; }

    /// <summary>Back to front: the last layer is the ground the village stands on.</summary>
    public IReadOnlyList<HillLayer> Hills { get; }

    public IReadOnlyList<House> Houses { get; }

    /// <summary>Every light source; houses refer to their windows by index into this list.</summary>
    public IReadOnlyList<LampSpec> Lamps { get; }

    public HillLayer Ground => Hills[^1];

    /// <param name="lampOnLuminance">The profile's base switch-on threshold that each lamp jitters around.</param>
    public static Landscape Generate(Rng rng, float lampOnLuminance)
    {
        ArgumentNullException.ThrowIfNull(rng);

        var stars = new Star[StarCount];
        for (var i = 0; i < stars.Length; i++)
        {
            // Squaring Y packs stars toward the zenith, where the sky is darkest.
            var y = (float)Math.Pow(rng.NextDouble(), 1.6);
            stars[i] = new Star(
                (float)rng.NextDouble(), y,
                Size: rng.NextDouble() < 0.15 ? 2f : 1f,
                Brightness: rng.Range(0.35f, 1f),
                TwinklePhase: rng.Range(0f, MathF.Tau),
                TwinkleRate: rng.Range(0.8f, 3f));
        }

        var hills = new[]
        {
            new HillLayer(0.66f, 0.16f, LinearColor.FromHex("#4a6a8a"), 0.60f, Ridge(rng, octaves: 4, roughness: 0.55f)),
            new HillLayer(0.74f, 0.11f, LinearColor.FromHex("#3d6b45"), 0.30f, Ridge(rng, octaves: 4, roughness: 0.50f)),
            new HillLayer(0.84f, 0.05f, LinearColor.FromHex("#2c5232"), 0.00f, Ridge(rng, octaves: 3, roughness: 0.40f)),
        };

        var lamps = new List<LampSpec>();
        var houses = new List<House>();
        var ground = hills[^1];
        var warm = LinearColor.FromHex("#ffc070");

        // Houses in evenly spaced slots with a random offset each, so they never overlap.
        var slots = rng.Range(5, 8);
        for (var s = 0; s < slots; s++)
        {
            var width = rng.Range(0.05f, 0.08f);
            var slotWidth = 0.9f / slots;
            var x = 0.05f + s * slotWidth + rng.Range(0f, slotWidth - width);
            var height = rng.Range(0.05f, 0.08f);
            var baseY = MathF.Max(ground.TopAt(x), ground.TopAt(x + width)) + 0.01f;

            var windows = new List<int>();
            var columns = width > 0.065f ? 2 : 1;
            for (var c = 0; c < columns; c++)
            {
                var wx = x + width * (c + 0.5f) / columns;
                var wy = baseY - height * 0.55f;
                windows.Add(lamps.Count);
                lamps.Add(new LampSpec(LampKind.Window, wx, wy, warm * rng.Range(0.8f, 1.2f), Jitter(rng, lampOnLuminance)));
            }

            houses.Add(new House(x, width, height, height * rng.Range(0.35f, 0.55f),
                LinearColor.FromHex("#c8b8a0") * rng.Range(0.8f, 1.1f),
                LinearColor.FromHex("#8a3a2a") * rng.Range(0.8f, 1.2f),
                windows));
        }

        // Street lamps between the houses come on a little earlier than windows.
        for (var i = 0; i < 4; i++)
        {
            var x = 0.12f + i * 0.25f + rng.Range(-0.03f, 0.03f);
            lamps.Add(new LampSpec(LampKind.StreetLamp, x, ground.TopAt(x) - 0.06f, LinearColor.FromHex("#ffe0a0") * 1.4f,
                Jitter(rng, lampOnLuminance * 1.25f)));
        }

        return new Landscape(stars, hills, houses, lamps);
    }

    // ±30% around the base threshold.
    private static float Jitter(Rng rng, float threshold) => threshold * rng.Range(0.7f, 1.3f);

    /// <summary>
    /// 1D fractal value noise: random heights on a coarse lattice, smoothly interpolated, then
    /// finer octaves added at decreasing amplitude. Normalized to 0..1.
    /// </summary>
    private static float[] Ridge(Rng rng, int octaves, float roughness)
    {
        var heights = new float[HillSamples];
        var amplitude = 1f;
        var lattice = 3;
        for (var o = 0; o < octaves; o++)
        {
            var points = new float[lattice + 1];
            for (var p = 0; p < points.Length; p++)
            {
                points[p] = (float)rng.NextDouble();
            }
            for (var i = 0; i < heights.Length; i++)
            {
                var f = i / (float)(heights.Length - 1) * lattice;
                var cell = Math.Min((int)f, lattice - 1);
                var t = f - cell;
                t = t * t * (3f - 2f * t);
                heights[i] += amplitude * (points[cell] + (points[cell + 1] - points[cell]) * t);
            }
            amplitude *= roughness;
            lattice *= 2;
        }

        var min = heights.Min();
        var range = MathF.Max(heights.Max() - min, 1e-6f);
        for (var i = 0; i < heights.Length; i++)
        {
            heights[i] = (heights[i] - min) / range;
        }
        return heights;
    }
}
