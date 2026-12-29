using DayNight.Core.Colors;
using DayNight.Core.Rendering;

namespace DayNight.Preview;

/// <summary>
/// A minimal CPU rasterizer for <see cref="ICanvas"/>: alpha-blended rectangles and circles
/// and additive glows into an RGB buffer. Draws into a sub-rectangle of the image starting at
/// <see cref="OriginX"/>, <see cref="OriginY"/>, so one image can hold several panels.
/// </summary>
public sealed class SoftwareCanvas : ICanvas
{
    private readonly byte[] _rgb;

    public SoftwareCanvas(int width, int height)
    {
        if (width <= 0 || height <= 0)
        {
            throw new ArgumentOutOfRangeException(nameof(width), "Image must have a positive size.");
        }
        Width = width;
        Height = height;
        _rgb = new byte[width * height * 3];
    }

    public int Width { get; }

    public int Height { get; }

    public int OriginX { get; set; }

    public int OriginY { get; set; }

    /// <summary>Panel size: drawing is clipped to [Origin, Origin + Clip).</summary>
    public int ClipWidth { get; set; }

    public int ClipHeight { get; set; }

    public ReadOnlySpan<byte> Pixels => _rgb;

    public void FillRect(float x, float y, float width, float height, Rgba color)
    {
        var (x0, x1) = Span(x, x + width, ClipWidth);
        var (y0, y1) = Span(y, y + height, ClipHeight);
        var a = color.A / 255f;
        for (var py = y0; py < y1; py++)
        {
            for (var px = x0; px < x1; px++)
            {
                Blend(px, py, color, a);
            }
        }
    }

    public void FillCircle(float centerX, float centerY, float radius, Rgba color)
    {
        var (x0, x1) = Span(centerX - radius - 1, centerX + radius + 1, ClipWidth);
        var (y0, y1) = Span(centerY - radius - 1, centerY + radius + 1, ClipHeight);
        var a = color.A / 255f;
        for (var py = y0; py < y1; py++)
        {
            for (var px = x0; px < x1; px++)
            {
                var d = Distance(px, py, centerX, centerY);
                var coverage = Math.Clamp(radius - d + 0.5f, 0f, 1f); // 1-pixel anti-aliased edge
                if (coverage > 0)
                {
                    Blend(px, py, color, a * coverage);
                }
            }
        }
    }

    public void Glow(float centerX, float centerY, float radius, Rgba color)
    {
        var (x0, x1) = Span(centerX - radius, centerX + radius, ClipWidth);
        var (y0, y1) = Span(centerY - radius, centerY + radius, ClipHeight);
        var strength = color.A / 255f;
        for (var py = y0; py < y1; py++)
        {
            for (var px = x0; px < x1; px++)
            {
                var falloff = 1f - Distance(px, py, centerX, centerY) / radius;
                if (falloff <= 0)
                {
                    continue;
                }
                var k = strength * falloff * falloff; // the same quadratic falloff as the desktop glow texture
                var i = Index(px, py);
                _rgb[i] = Add(_rgb[i], color.R * k);
                _rgb[i + 1] = Add(_rgb[i + 1], color.G * k);
                _rgb[i + 2] = Add(_rgb[i + 2], color.B * k);
            }
        }
    }

    private static float Distance(int px, int py, float cx, float cy)
    {
        var dx = px + 0.5f - cx;
        var dy = py + 0.5f - cy;
        return MathF.Sqrt(dx * dx + dy * dy);
    }

    private static (int From, int To) Span(float start, float end, int limit) =>
        ((int)Math.Clamp(MathF.Floor(start), 0, limit), (int)Math.Clamp(MathF.Ceiling(end), 0, limit));

    private int Index(int px, int py) => ((OriginY + py) * Width + OriginX + px) * 3;

    private void Blend(int px, int py, Rgba c, float a)
    {
        var i = Index(px, py);
        _rgb[i] = (byte)(_rgb[i] + (c.R - _rgb[i]) * a);
        _rgb[i + 1] = (byte)(_rgb[i + 1] + (c.G - _rgb[i + 1]) * a);
        _rgb[i + 2] = (byte)(_rgb[i + 2] + (c.B - _rgb[i + 2]) * a);
    }

    private static byte Add(byte value, float amount) => (byte)Math.Min(255f, value + amount);
}
