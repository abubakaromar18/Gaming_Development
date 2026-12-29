namespace DayNight.Core.Sky;

/// <summary>
/// Where a sun or moon is on its arc. <see cref="Angle"/> runs 0 at the eastern horizon,
/// π/2 overhead and π at the western horizon; (π, 2π) is below the horizon.
/// </summary>
/// <param name="Across">−1 (east, left of the screen) to +1 (west, right).</param>
/// <param name="Elevation">−1 (straight down) to +1 (overhead); positive means above the horizon.</param>
public readonly record struct CelestialPosition(double Angle, float Across, float Elevation)
{
    public bool AboveHorizon => Elevation > 0f;

    public static CelestialPosition FromAngle(double angle)
    {
        var a = angle % (2 * Math.PI);
        if (a < 0)
        {
            a += 2 * Math.PI;
        }
        return new CelestialPosition(a, (float)-Math.Cos(a), (float)Math.Sin(a));
    }
}

/// <summary>
/// Maps the time of day onto a circular sun path. The visible half of the circle is stretched
/// over the hours between sunrise and sunset, and the hidden half over the night, so the sun
/// is exactly on the horizon at the authored sunrise and sunset even when day and night have
/// different lengths. The moon rides the opposite side of the same circle.
/// </summary>
public sealed class SunPath
{
    private readonly double _sunrise;
    private readonly double _daylight;

    public SunPath(double sunriseHour, double sunsetHour)
    {
        if (!(sunsetHour > sunriseHour) || sunriseHour < 0 || sunsetHour >= 24)
        {
            throw new ArgumentException("Sunrise and sunset must be hours in [0, 24) with sunset after sunrise.");
        }
        _sunrise = sunriseHour;
        _daylight = sunsetHour - sunriseHour;
    }

    public CelestialPosition SunAt(double hour) => CelestialPosition.FromAngle(SunAngle(hour));

    public CelestialPosition MoonAt(double hour) => CelestialPosition.FromAngle(SunAngle(hour) + Math.PI);

    private double SunAngle(double hour)
    {
        var sinceSunrise = Time.KeyframeTrack<double>.Wrap(hour - _sunrise);
        return sinceSunrise <= _daylight
            ? Math.PI * sinceSunrise / _daylight
            : Math.PI + Math.PI * (sinceSunrise - _daylight) / (24.0 - _daylight);
    }
}
