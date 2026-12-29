using DayNight.Core.Rendering;
using DayNight.Core.Simulation;

namespace DayNight.Core.Tests;

public class ComposerTests
{
    private const float W = 960;
    private const float H = 540;

    private static RecordingCanvas Render(double hour, bool grading = true)
    {
        var world = DayNightWorld.Create(seed: 21, startHour: hour);
        var canvas = new RecordingCanvas();
        new SceneComposer(canvas) { GradingEnabled = grading }.Draw(world, W, H);
        return canvas;
    }

    private static int StarCount(RecordingCanvas canvas) =>
        canvas.Of(RecordingCanvas.Kind.Rect).Count(c => c.W <= 2f && c.H <= 2f && c.Y < H * 0.66f);

    [Fact]
    public void Night_sky_has_stars_and_noon_has_none()
    {
        Assert.Equal(World.Landscape.StarCount, StarCount(Render(0)));
        Assert.Equal(0, StarCount(Render(12.25)));
    }

    [Fact]
    public void Night_has_lamp_glows_and_noon_does_not()
    {
        var night = Render(0).Of(RecordingCanvas.Kind.Glow).Count();
        var noon = Render(12.25).Of(RecordingCanvas.Kind.Glow).Count();
        Assert.True(night > 10, $"{night} glows at night");
        Assert.True(noon <= 3, $"{noon} glows at noon"); // just the sun
    }

    [Fact]
    public void Noon_sky_is_brighter_and_bluer_than_midnight()
    {
        var noon = Render(12.25).Calls[0].Color;
        var night = Render(0).Calls[0].Color;
        Assert.True(noon.B > night.B + 100);
        Assert.True(noon.B > noon.R);
    }

    [Fact]
    public void Grading_changes_the_night_frame()
    {
        var graded = Render(0, grading: true).Calls.Select(c => c.Color).ToList();
        var raw = Render(0, grading: false).Calls.Select(c => c.Color).ToList();
        Assert.Equal(raw.Count, graded.Count);
        Assert.True(graded.Zip(raw).Count(p => p.First != p.Second) > graded.Count / 2);
    }

    [Theory]
    [InlineData(0.0)]
    [InlineData(6.0)]
    [InlineData(12.25)]
    [InlineData(18.5)]
    public void Draw_calls_stay_inside_a_generous_viewport(double hour)
    {
        Assert.All(Render(hour).Calls, c =>
        {
            Assert.InRange(c.X, -W * 0.2f, W * 1.2f);
            Assert.InRange(c.Y, -H * 0.2f, H * 1.2f);
            Assert.True(float.IsFinite(c.W) && c.W >= 0);
        });
    }

    [Fact]
    public void Timeline_marker_tracks_the_clock()
    {
        var calls = Render(18).Of(RecordingCanvas.Kind.Rect).ToList();
        var marker = calls[^1];
        Assert.Equal(W * 18f / 24f, marker.X + marker.W / 2, 2);
    }

    [Fact]
    public void Rejects_an_empty_viewport()
    {
        var world = DayNightWorld.Create(seed: 1);
        Assert.Throws<ArgumentOutOfRangeException>(() => new SceneComposer(new RecordingCanvas()).Draw(world, 0, 100));
    }
}
