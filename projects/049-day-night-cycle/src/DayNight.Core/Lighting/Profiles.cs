using DayNight.Core.Colors;
using DayNight.Core.Time;

namespace DayNight.Core.Lighting;

/// <summary>Built-in lighting presets. <see cref="Temperate"/> is the file to tune.</summary>
public static class Profiles
{
    /// <summary>
    /// A clear temperate day: sunrise 06:00, sunset 18:30. Keys bunch up around sunrise and
    /// sunset because that is where the light changes fastest; the middle of the day and the
    /// middle of the night need only one key each.
    /// </summary>
    public static DayNightProfile Temperate()
    {
        var keys = new[]
        {
            //   hour  zenith     horizon    ambient    ×      sun        ×     stars grade: exp   sat   con   tint
            Key(0.0,  "#03050f", "#0d1733", "#3a4a80", 0.50f, "#000000", 0f,   1.00f, 1.00f, 0.70f, 1.05f, "#c4d0ff"),
            Key(4.8,  "#050a1c", "#1a2347", "#3a4a80", 0.55f, "#000000", 0f,   0.90f, 1.00f, 0.72f, 1.05f, "#c8d0ff"),
            Key(5.6,  "#1b2a55", "#c86a5a", "#8a6f9a", 0.40f, "#ff7a40", 0.6f, 0.35f, 1.00f, 0.80f, 1.00f, "#ffd8c8"),
            Key(6.4,  "#4a78b8", "#ffb070", "#ffc8a0", 0.65f, "#ffb060", 1.4f, 0.00f, 1.05f, 1.00f, 1.00f, "#ffe8d4"),
            Key(8.0,  "#3f7fd6", "#a8d0f0", "#fff0dc", 0.92f, "#fff2d0", 2.0f, 0.00f, 1.00f, 1.05f, 1.00f, "#fff8f0"),
            Key(12.25,"#2f6fd8", "#9cc8f2", "#ffffff", 1.00f, "#ffffff", 2.4f, 0.00f, 1.00f, 1.10f, 1.05f, "#ffffff"),
            Key(16.0, "#3a72cc", "#b8d2ea", "#fff2d8", 0.95f, "#fff0c8", 2.0f, 0.00f, 1.00f, 1.05f, 1.00f, "#fff6e8"),
            Key(17.7, "#4a6cb0", "#ffb060", "#ffc890", 0.72f, "#ffa040", 1.6f, 0.00f, 1.05f, 1.15f, 1.05f, "#ffe0b8"),
            Key(18.5, "#2e3c78", "#e8604a", "#c87a7a", 0.40f, "#ff5030", 1.0f, 0.15f, 1.00f, 0.95f, 1.05f, "#ffc8c0"),
            Key(19.4, "#101a40", "#4a3a6a", "#5a5a9a", 0.45f, "#000000", 0f,   0.70f, 1.00f, 0.80f, 1.05f, "#d0d0ff"),
            Key(20.6, "#04071a", "#111c3c", "#3a4a80", 0.50f, "#000000", 0f,   1.00f, 1.00f, 0.70f, 1.05f, "#c4d0ff"),
        };

        return new DayNightProfile(
            sunriseHour: 6.0,
            sunsetHour: 18.5,
            twilightHours: 1.2,
            atmosphere: new KeyframeTrack<Atmosphere>(keys, Atmosphere.Lerp, Easing.Smooth),
            lampOnLuminance: 0.16f,
            lampHysteresis: 0.05f);
    }

    private static Keyframe<Atmosphere> Key(
        double hour, string zenith, string horizon, string ambient, float ambientIntensity,
        string sun, float sunIntensity, float stars,
        float exposure, float saturation, float contrast, string tint) =>
        new(hour, new Atmosphere(
            LinearColor.FromHex(zenith),
            LinearColor.FromHex(horizon),
            LinearColor.FromHex(ambient) * ambientIntensity,
            LinearColor.FromHex(sun) * sunIntensity,
            stars,
            new ColorGrade(exposure, saturation, contrast, LinearColor.FromHex(tint))));
}
