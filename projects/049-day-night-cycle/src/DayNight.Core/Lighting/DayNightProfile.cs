using DayNight.Core.Time;

namespace DayNight.Core.Lighting;

/// <summary>
/// The tunable description of a day: when the sun rises and sets, how long twilight lasts,
/// the lighting keyframes, and when lamps come on. Validated once at construction so the
/// simulation never has to check its inputs every frame.
/// </summary>
public sealed class DayNightProfile
{
    public DayNightProfile(
        double sunriseHour,
        double sunsetHour,
        double twilightHours,
        KeyframeTrack<Atmosphere> atmosphere,
        float lampOnLuminance,
        float lampHysteresis)
    {
        RequireHour(sunriseHour, nameof(sunriseHour));
        RequireHour(sunsetHour, nameof(sunsetHour));
        if (sunsetHour <= sunriseHour)
        {
            throw new ArgumentException("Sunset must come after sunrise on the same day.", nameof(sunsetHour));
        }
        var daylight = sunsetHour - sunriseHour;
        var night = KeyframeTrack<double>.HoursPerDay - daylight;
        if (!double.IsFinite(twilightHours) || twilightHours <= 0 || twilightHours >= Math.Min(daylight, night))
        {
            throw new ArgumentOutOfRangeException(nameof(twilightHours), "Twilight must be positive and shorter than both the day and the night.");
        }
        if (!float.IsFinite(lampOnLuminance) || lampOnLuminance <= 0)
        {
            throw new ArgumentOutOfRangeException(nameof(lampOnLuminance), "Lamp threshold must be a positive luminance.");
        }
        if (!float.IsFinite(lampHysteresis) || lampHysteresis < 0)
        {
            throw new ArgumentOutOfRangeException(nameof(lampHysteresis), "Lamp hysteresis must be non-negative.");
        }

        SunriseHour = sunriseHour;
        SunsetHour = sunsetHour;
        TwilightHours = twilightHours;
        Atmosphere = atmosphere ?? throw new ArgumentNullException(nameof(atmosphere));
        LampOnLuminance = lampOnLuminance;
        LampHysteresis = lampHysteresis;
    }

    public double SunriseHour { get; }

    public double SunsetHour { get; }

    /// <summary>Length of dawn and of dusk, each centred on sunrise and sunset.</summary>
    public double TwilightHours { get; }

    public KeyframeTrack<Atmosphere> Atmosphere { get; }

    /// <summary>Ambient luminance below which lamps switch on (each lamp jitters this a little).</summary>
    public float LampOnLuminance { get; }

    /// <summary>How much brighter than its on-threshold it must get before a lamp switches off.</summary>
    public float LampHysteresis { get; }

    /// <summary>Hour of solar noon: halfway between sunrise and sunset.</summary>
    public double NoonHour => (SunriseHour + SunsetHour) / 2.0;

    /// <summary>Hour of solar midnight: halfway through the night.</summary>
    public double MidnightHour => KeyframeTrack<double>.Wrap(SunsetHour + (KeyframeTrack<double>.HoursPerDay - (SunsetHour - SunriseHour)) / 2.0);

    public DayPhase PhaseAt(double hour)
    {
        var h = KeyframeTrack<double>.Wrap(hour);
        var half = TwilightHours / 2.0;
        if (Within(h, SunriseHour - half, SunriseHour + half))
        {
            return DayPhase.Dawn;
        }
        if (Within(h, SunsetHour - half, SunsetHour + half))
        {
            return DayPhase.Dusk;
        }
        return h > SunriseHour && h < SunsetHour ? DayPhase.Day : DayPhase.Night;
    }

    // Half-open [start, end) on the 24-hour circle, so a twilight window may cross midnight.
    private static bool Within(double hour, double start, double end)
    {
        var offset = KeyframeTrack<double>.Wrap(hour - start);
        return offset < end - start;
    }

    private static void RequireHour(double hour, string name)
    {
        if (!double.IsFinite(hour) || hour < 0 || hour >= KeyframeTrack<double>.HoursPerDay)
        {
            throw new ArgumentOutOfRangeException(name, "Hours must be in [0, 24).");
        }
    }
}
