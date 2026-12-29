using DayNight.Core.Lighting;
using DayNight.Core.Sky;
using DayNight.Core.Time;

namespace DayNight.Core.Tests;

public class ProfileTests
{
    private readonly DayNightProfile _profile = Profiles.Temperate();

    [Theory]
    [InlineData(0.0, DayPhase.Night)]
    [InlineData(5.0, DayPhase.Night)]
    [InlineData(5.5, DayPhase.Dawn)]
    [InlineData(6.0, DayPhase.Dawn)]
    [InlineData(7.0, DayPhase.Day)]
    [InlineData(12.0, DayPhase.Day)]
    [InlineData(18.5, DayPhase.Dusk)]
    [InlineData(19.5, DayPhase.Night)]
    [InlineData(23.9, DayPhase.Night)]
    public void Phases_follow_sunrise_and_sunset(double hour, DayPhase expected) =>
        Assert.Equal(expected, _profile.PhaseAt(hour));

    [Fact]
    public void Twilight_windows_may_cross_midnight()
    {
        var track = new KeyframeTrack<Atmosphere>(Profiles.Temperate().Atmosphere.Keys, Atmosphere.Lerp);
        // Sunrise at 00:30 with a 2-hour twilight: dawn runs from 23:30 to 01:30.
        var polar = new DayNightProfile(0.5, 20.0, 2.0, track, 0.1f, 0f);
        Assert.Equal(DayPhase.Dawn, polar.PhaseAt(23.75));
        Assert.Equal(DayPhase.Dawn, polar.PhaseAt(0.25));
        Assert.Equal(DayPhase.Day, polar.PhaseAt(1.5));
        Assert.Equal(DayPhase.Night, polar.PhaseAt(22.0));
    }

    [Fact]
    public void Noon_is_brightest_and_midnight_darkest()
    {
        var noon = _profile.Atmosphere.Evaluate(_profile.NoonHour).Ambient.Luminance;
        var midnight = _profile.Atmosphere.Evaluate(_profile.MidnightHour).Ambient.Luminance;
        for (var h = 0.0; h < 24.0; h += 0.25)
        {
            var lum = _profile.Atmosphere.Evaluate(h).Ambient.Luminance;
            Assert.InRange(lum, midnight - 0.02f, noon + 1e-4f);
        }
        Assert.True(noon > midnight * 5);
    }

    [Fact]
    public void Stars_show_only_at_night()
    {
        Assert.Equal(1f, _profile.Atmosphere.Evaluate(0).StarVisibility, 4);
        Assert.Equal(0f, _profile.Atmosphere.Evaluate(_profile.NoonHour).StarVisibility, 4);
    }

    [Fact]
    public void Night_grade_is_colder_and_less_saturated_than_noon()
    {
        var night = _profile.Atmosphere.Evaluate(0).Grade;
        var noon = _profile.Atmosphere.Evaluate(_profile.NoonHour).Grade;
        Assert.True(night.Saturation < noon.Saturation);
        Assert.True(night.Tint.B > night.Tint.R); // blue cast
    }

    [Fact]
    public void Light_changes_continuously_with_no_jumps()
    {
        // Sample every game minute: no step may change the ambient light by more than 2%.
        var previous = _profile.Atmosphere.Evaluate(0).Ambient.Luminance;
        for (var minute = 1; minute <= 24 * 60; minute++)
        {
            var lum = _profile.Atmosphere.Evaluate(minute / 60.0).Ambient.Luminance;
            Assert.True(MathF.Abs(lum - previous) < 0.02f, $"Jump of {lum - previous} at minute {minute}.");
            previous = lum;
        }
    }

    [Fact]
    public void Constructor_validates_the_schedule()
    {
        var track = _profile.Atmosphere;
        Assert.Throws<ArgumentException>(() => new DayNightProfile(18, 6, 1, track, 0.1f, 0f));
        Assert.Throws<ArgumentOutOfRangeException>(() => new DayNightProfile(6, 18, 0, track, 0.1f, 0f));
        Assert.Throws<ArgumentOutOfRangeException>(() => new DayNightProfile(6, 18, 12, track, 0.1f, 0f));
        Assert.Throws<ArgumentOutOfRangeException>(() => new DayNightProfile(6, 24, 1, track, 0.1f, 0f));
        Assert.Throws<ArgumentOutOfRangeException>(() => new DayNightProfile(6, 18, 1, track, 0f, 0f));
        Assert.Throws<ArgumentOutOfRangeException>(() => new DayNightProfile(6, 18, 1, track, 0.1f, -1f));
    }

    [Fact]
    public void Sun_rises_east_peaks_at_noon_and_sets_west()
    {
        var path = new SunPath(6, 18.5);
        var rise = path.SunAt(6);
        var noon = path.SunAt(12.25);
        var set = path.SunAt(18.5);
        Assert.Equal(0f, rise.Elevation, 4);
        Assert.Equal(-1f, rise.Across, 4);
        Assert.Equal(1f, noon.Elevation, 4);
        Assert.Equal(0f, set.Elevation, 4);
        Assert.Equal(1f, set.Across, 4);
        Assert.False(path.SunAt(0).AboveHorizon);
    }

    [Fact]
    public void Moon_is_opposite_the_sun()
    {
        var path = new SunPath(6, 18.5);
        for (var h = 0.0; h < 24; h += 1.5)
        {
            Assert.Equal(-path.SunAt(h).Elevation, path.MoonAt(h).Elevation, 4);
            Assert.Equal(-path.SunAt(h).Across, path.MoonAt(h).Across, 4);
        }
        Assert.Equal(1f, path.MoonAt(_profile.MidnightHour).Elevation, 4);
    }
}
