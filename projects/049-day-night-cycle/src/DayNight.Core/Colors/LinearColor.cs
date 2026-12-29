using System.Globalization;

namespace DayNight.Core.Colors;

/// <summary>
/// An RGB color in linear light, the space where adding and blending light is physically
/// meaningful. Colors are authored as sRGB hex codes (what an artist's color picker gives),
/// converted to linear once, blended here, and converted back to sRGB only for output.
/// Channels are not clamped: values above 1 are bright light, which grading then tames.
/// </summary>
public readonly record struct LinearColor(float R, float G, float B)
{
    public static LinearColor Black => new(0f, 0f, 0f);

    public static LinearColor White => new(1f, 1f, 1f);

    /// <summary>Relative luminance (Rec. 709 weights), i.e. how bright the color looks.</summary>
    public float Luminance => 0.2126f * R + 0.7152f * G + 0.0722f * B;

    public static LinearColor FromSrgb(byte r, byte g, byte b) =>
        new(SrgbToLinear(r / 255f), SrgbToLinear(g / 255f), SrgbToLinear(b / 255f));

    /// <summary>Parses "#RRGGBB" (the leading # is optional).</summary>
    public static LinearColor FromHex(string hex)
    {
        ArgumentNullException.ThrowIfNull(hex);
        var digits = hex.StartsWith('#') ? hex[1..] : hex;
        if (digits.Length != 6 || !uint.TryParse(digits, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var rgb))
        {
            throw new FormatException($"Expected a color like \"#RRGGBB\", got \"{hex}\".");
        }
        return FromSrgb((byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb);
    }

    public static LinearColor Lerp(LinearColor a, LinearColor b, float t) =>
        new(a.R + (b.R - a.R) * t, a.G + (b.G - a.G) * t, a.B + (b.B - a.B) * t);

    public static LinearColor operator +(LinearColor a, LinearColor b) => new(a.R + b.R, a.G + b.G, a.B + b.B);

    /// <summary>Component-wise product: light of color <paramref name="a"/> hitting a surface of albedo <paramref name="b"/>.</summary>
    public static LinearColor operator *(LinearColor a, LinearColor b) => new(a.R * b.R, a.G * b.G, a.B * b.B);

    public static LinearColor operator *(LinearColor c, float s) => new(c.R * s, c.G * s, c.B * s);

    /// <summary>Clamps to [0, 1] and encodes as 8-bit sRGB for display.</summary>
    public Rgba ToSrgb(byte alpha = 255) => new(Encode(R), Encode(G), Encode(B), alpha);

    public override string ToString() =>
        string.Create(CultureInfo.InvariantCulture, $"({R:0.###}, {G:0.###}, {B:0.###})");

    // The exact piecewise sRGB transfer functions (IEC 61966-2-1), not the 2.2 approximation.
    internal static float SrgbToLinear(float c) =>
        c <= 0.04045f ? c / 12.92f : MathF.Pow((c + 0.055f) / 1.055f, 2.4f);

    internal static float LinearToSrgb(float c) =>
        c <= 0.0031308f ? c * 12.92f : 1.055f * MathF.Pow(c, 1f / 2.4f) - 0.055f;

    private static byte Encode(float linear)
    {
        var clamped = float.IsNaN(linear) ? 0f : Math.Clamp(linear, 0f, 1f);
        return (byte)MathF.Round(LinearToSrgb(clamped) * 255f);
    }
}
