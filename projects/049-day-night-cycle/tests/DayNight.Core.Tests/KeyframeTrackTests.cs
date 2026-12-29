using DayNight.Core.Time;

namespace DayNight.Core.Tests;

public class KeyframeTrackTests
{
    private static float Lerp(float a, float b, float t) => a + (b - a) * t;

    private static KeyframeTrack<float> Track(Easing easing, params (double Hour, float Value)[] keys) =>
        new(keys.Select(k => new Keyframe<float>(k.Hour, k.Value)), Lerp, easing);

    [Fact]
    public void Returns_exact_values_at_keys()
    {
        var track = Track(Easing.Smooth, (6, 10f), (12, 20f), (18, 5f));
        Assert.Equal(10f, track.Evaluate(6));
        Assert.Equal(20f, track.Evaluate(12));
        Assert.Equal(5f, track.Evaluate(18));
    }

    [Fact]
    public void Interpolates_between_keys()
    {
        var track = Track(Easing.Linear, (6, 0f), (12, 60f));
        Assert.Equal(30f, track.Evaluate(9), 4);
        Assert.Equal(10f, track.Evaluate(7), 4);
    }

    [Fact]
    public void Smooth_easing_matches_linear_at_the_midpoint_and_eases_near_keys()
    {
        var linear = Track(Easing.Linear, (6, 0f), (12, 60f));
        var smooth = Track(Easing.Smooth, (6, 0f), (12, 60f));
        Assert.Equal(linear.Evaluate(9), smooth.Evaluate(9), 4);
        Assert.True(smooth.Evaluate(6.5) < linear.Evaluate(6.5)); // slow out of the key
        Assert.True(smooth.Evaluate(11.5) > linear.Evaluate(11.5)); // slow into the next
    }

    [Fact]
    public void Wraps_around_midnight()
    {
        // 22:00 = 0 and 02:00 = 40: midnight is halfway through that span.
        var track = Track(Easing.Linear, (2, 40f), (22, 0f));
        Assert.Equal(20f, track.Evaluate(0), 4);
        Assert.Equal(10f, track.Evaluate(23), 4);
        Assert.Equal(30f, track.Evaluate(1), 4);
    }

    [Fact]
    public void Is_continuous_across_midnight()
    {
        var track = Track(Easing.Smooth, (5, 1f), (13, 9f), (21, 3f));
        Assert.Equal(track.Evaluate(23.9999), track.Evaluate(0), 3);
    }

    [Theory]
    [InlineData(-1.0, 23.0)]
    [InlineData(25.5, 1.5)]
    [InlineData(48.0, 0.0)]
    [InlineData(-24.0, 0.0)]
    public void Out_of_range_hours_wrap(double hour, double expected)
    {
        Assert.Equal(expected, KeyframeTrack<float>.Wrap(hour), 9);
        var track = Track(Easing.Linear, (0, 0f), (12, 12f));
        Assert.Equal(track.Evaluate(expected), track.Evaluate(hour), 4);
    }

    [Fact]
    public void A_single_key_is_constant()
    {
        var track = Track(Easing.Smooth, (8, 3f));
        Assert.Equal(3f, track.Evaluate(0));
        Assert.Equal(3f, track.Evaluate(17.3));
    }

    [Fact]
    public void Rejects_bad_key_sets()
    {
        Assert.Throws<ArgumentException>(() => Track(Easing.Linear));
        Assert.Throws<ArgumentException>(() => Track(Easing.Linear, (12, 0f), (6, 1f)));
        Assert.Throws<ArgumentException>(() => Track(Easing.Linear, (6, 0f), (6, 1f)));
        Assert.Throws<ArgumentOutOfRangeException>(() => Track(Easing.Linear, (24, 0f)));
        Assert.Throws<ArgumentOutOfRangeException>(() => Track(Easing.Linear, (-0.5, 0f)));
        Assert.Throws<ArgumentOutOfRangeException>(() => KeyframeTrack<float>.Wrap(double.NaN));
    }
}
