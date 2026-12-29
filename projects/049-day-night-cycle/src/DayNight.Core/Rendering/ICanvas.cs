using DayNight.Core.Colors;

namespace DayNight.Core.Rendering;

/// <summary>
/// The three primitives the scene is drawn with, in screen pixels. The MonoGame host
/// implements them with stretched textures, the preview tool with a software rasterizer, and
/// tests with a recorder.
/// </summary>
public interface ICanvas
{
    /// <summary>Alpha-blended axis-aligned rectangle.</summary>
    void FillRect(float x, float y, float width, float height, Rgba color);

    /// <summary>Alpha-blended filled circle.</summary>
    void FillCircle(float centerX, float centerY, float radius, Rgba color);

    /// <summary>
    /// Additive radial glow that fades to nothing at <paramref name="radius"/>. Alpha is the
    /// glow's strength. Light adds up, so overlapping glows get brighter instead of covering
    /// each other.
    /// </summary>
    void Glow(float centerX, float centerY, float radius, Rgba color);
}
