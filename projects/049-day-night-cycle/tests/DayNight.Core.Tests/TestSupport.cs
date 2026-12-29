using DayNight.Core.Colors;
using DayNight.Core.Rendering;

namespace DayNight.Core.Tests;

/// <summary>An <see cref="ICanvas"/> that records every call, for assertions about what was drawn.</summary>
public sealed class RecordingCanvas : ICanvas
{
    public enum Kind { Rect, Circle, Glow }

    public readonly record struct Call(Kind Kind, float X, float Y, float W, float H, Rgba Color);

    public List<Call> Calls { get; } = new();

    public IEnumerable<Call> Of(Kind kind) => Calls.Where(c => c.Kind == kind);

    public void FillRect(float x, float y, float width, float height, Rgba color) =>
        Calls.Add(new Call(Kind.Rect, x, y, width, height, color));

    public void FillCircle(float centerX, float centerY, float radius, Rgba color) =>
        Calls.Add(new Call(Kind.Circle, centerX, centerY, radius, radius, color));

    public void Glow(float centerX, float centerY, float radius, Rgba color) =>
        Calls.Add(new Call(Kind.Glow, centerX, centerY, radius, radius, color));
}
