using CharacterAnimator.Core.Poses;

namespace CharacterAnimator.Core.Rendering;

/// <summary>
/// The two primitives the core draws with, on a fixed logical resolution. Text is built from
/// rectangles by <see cref="PixelFont"/>, so the platform layer needs no assets and tests can
/// record exactly what was drawn.
/// </summary>
public interface ICanvas
{
    /// <summary>Fill an axis-aligned rectangle. Colors use straight (not premultiplied) alpha.</summary>
    void FillRect(float x, float y, float width, float height, Rgba color);

    /// <summary>Draw a straight line with square ends.</summary>
    void DrawLine(Vec2 from, Vec2 to, float thickness, Rgba color);
}

/// <summary>An 8-bit RGBA color with straight alpha.</summary>
public readonly record struct Rgba(byte R, byte G, byte B, byte A = 255)
{
    /// <summary>The same color with alpha set from <paramref name="alpha"/> in [0, 1].</summary>
    public Rgba WithAlpha(float alpha) =>
        this with { A = (byte)MathF.Round(Math.Clamp(alpha, 0f, 1f) * 255f) };

    public static Rgba Lerp(Rgba a, Rgba b, float t)
    {
        t = Math.Clamp(t, 0f, 1f);
        return new Rgba(Mix(a.R, b.R, t), Mix(a.G, b.G, t), Mix(a.B, b.B, t), Mix(a.A, b.A, t));
    }

    private static byte Mix(byte a, byte b, float t) => (byte)MathF.Round(a + (b - a) * t);
}
