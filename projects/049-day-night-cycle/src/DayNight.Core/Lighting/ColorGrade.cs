using DayNight.Core.Colors;

namespace DayNight.Core.Lighting;

/// <summary>
/// A screen-wide color grade, applied to every final color in the frame. This is what gives
/// night its cold, desaturated look and the golden hour its warmth, on top of the lighting
/// itself. Games usually do this in a post-process shader or with a 3D LUT; here it is a pure
/// function so it can be tested and run on the CPU per draw call.
/// </summary>
/// <param name="Exposure">Brightness multiplier (1 = unchanged).</param>
/// <param name="Saturation">0 = greyscale, 1 = unchanged, above 1 = more vivid.</param>
/// <param name="Contrast">Pivot around mid grey: 1 = unchanged, above 1 = punchier.</param>
/// <param name="Tint">Multiplied in last, like a colored filter over the lens.</param>
public readonly record struct ColorGrade(float Exposure, float Saturation, float Contrast, LinearColor Tint)
{
    /// <summary>Linear-light mid grey (18% reflectance), the usual contrast pivot.</summary>
    public const float MidGrey = 0.18f;

    public static ColorGrade Identity => new(1f, 1f, 1f, LinearColor.White);

    public LinearColor Apply(LinearColor color)
    {
        var c = color * Exposure;

        var luma = c.Luminance;
        c = LinearColor.Lerp(new LinearColor(luma, luma, luma), c, Saturation);

        c = new LinearColor(Pivot(c.R), Pivot(c.G), Pivot(c.B));
        return c * Tint;
    }

    public static ColorGrade Lerp(ColorGrade a, ColorGrade b, float t) => new(
        a.Exposure + (b.Exposure - a.Exposure) * t,
        a.Saturation + (b.Saturation - a.Saturation) * t,
        a.Contrast + (b.Contrast - a.Contrast) * t,
        LinearColor.Lerp(a.Tint, b.Tint, t));

    // Contrast in linear light: scale the distance from mid grey. Negative results are
    // clamped because there is no such thing as negative light.
    private float Pivot(float v) => MathF.Max(0f, (v - MidGrey) * Contrast + MidGrey);
}
