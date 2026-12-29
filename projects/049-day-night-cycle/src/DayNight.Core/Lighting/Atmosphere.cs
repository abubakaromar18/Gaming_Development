using DayNight.Core.Colors;

namespace DayNight.Core.Lighting;

/// <summary>
/// Everything about the light at one moment of the day. A profile authors a few of these as
/// keyframes and the track blends them field by field.
/// </summary>
/// <param name="SkyZenith">Sky color straight up.</param>
/// <param name="SkyHorizon">Sky color at the horizon; also the color distant hills fade into.</param>
/// <param name="Ambient">Light falling on every surface (color times intensity).</param>
/// <param name="SunColor">Color and brightness of the sun disc and its glow (black = no sun).</param>
/// <param name="StarVisibility">0 = no stars, 1 = full night sky.</param>
/// <param name="Grade">Screen-wide color grade for this time.</param>
public readonly record struct Atmosphere(
    LinearColor SkyZenith,
    LinearColor SkyHorizon,
    LinearColor Ambient,
    LinearColor SunColor,
    float StarVisibility,
    ColorGrade Grade)
{
    public static Atmosphere Lerp(Atmosphere a, Atmosphere b, float t) => new(
        LinearColor.Lerp(a.SkyZenith, b.SkyZenith, t),
        LinearColor.Lerp(a.SkyHorizon, b.SkyHorizon, t),
        LinearColor.Lerp(a.Ambient, b.Ambient, t),
        LinearColor.Lerp(a.SunColor, b.SunColor, t),
        a.StarVisibility + (b.StarVisibility - a.StarVisibility) * t,
        ColorGrade.Lerp(a.Grade, b.Grade, t));
}
