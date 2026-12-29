using DayNight.Core.Colors;
using DayNight.Core.Lighting;
using DayNight.Core.Simulation;
using DayNight.Core.World;

namespace DayNight.Core.Rendering;

/// <summary>
/// Turns world state into draw calls. All lighting math happens here in linear light:
/// surfaces are albedo × ambient, distant hills fade toward the horizon color (aerial
/// perspective), emitters such as lamps and the sun add their own light, and every final
/// color passes through the time-of-day <see cref="ColorGrade"/> before it is encoded to sRGB.
/// </summary>
public sealed class SceneComposer
{
    /// <summary>Screen height fraction of the strip that shows the 24-hour timeline.</summary>
    public const float TimelineHeight = 0.035f;

    private const int SkyBands = 64;
    private const float SkyBottom = 0.75f;

    private readonly ICanvas _canvas;
    private ColorGrade _grade = ColorGrade.Identity;

    public SceneComposer(ICanvas canvas) => _canvas = canvas ?? throw new ArgumentNullException(nameof(canvas));

    /// <summary>When false, colors are output ungraded, to compare the grade on and off.</summary>
    public bool GradingEnabled { get; set; } = true;

    /// <summary>When false, the timeline strip along the bottom is not drawn.</summary>
    public bool TimelineVisible { get; set; } = true;

    public void Draw(DayNightWorld world, float width, float height)
    {
        ArgumentNullException.ThrowIfNull(world);
        if (!(width > 0) || !(height > 0))
        {
            throw new ArgumentOutOfRangeException(nameof(width), "Viewport must have a positive size.");
        }

        var air = world.Atmosphere;
        _grade = GradingEnabled ? air.Grade : ColorGrade.Identity;

        DrawSky(air, width, height);
        DrawStars(world, air, width, height);
        DrawMoon(world, width, height);
        DrawSun(world, air, width, height);
        DrawHills(world.Landscape, air, width, height);
        DrawVillage(world, air, width, height);
        if (TimelineVisible)
        {
            DrawTimeline(world, width, height);
        }
    }

    /// <summary>Screen position of a body on its arc: a wide ellipse centred on the horizon.</summary>
    public static (float X, float Y) ArcPosition(Sky.CelestialPosition body, float width, float height) =>
        (width * (0.5f + 0.42f * body.Across), height * (0.66f - 0.55f * body.Elevation));

    private void DrawSky(Atmosphere air, float width, float height)
    {
        // Vertical gradient. The exponent keeps the zenith color over most of the sky and
        // brings the horizon color in near the bottom, as real skies do.
        var bandHeight = height * SkyBottom / SkyBands;
        for (var i = 0; i < SkyBands; i++)
        {
            var t = MathF.Pow((i + 0.5f) / SkyBands, 1.8f);
            var color = LinearColor.Lerp(air.SkyZenith, air.SkyHorizon, t);
            _canvas.FillRect(0, i * bandHeight, width, bandHeight + 1, Shade(color));
        }
    }

    private void DrawStars(DayNightWorld world, Atmosphere air, float width, float height)
    {
        if (air.StarVisibility <= 0.01f)
        {
            return;
        }
        var skyHeight = height * 0.66f;
        var time = (float)world.RealSeconds;
        foreach (var star in world.Landscape.Stars)
        {
            // Twinkle runs on real time: at 1000× time scale it would otherwise strobe.
            var twinkle = 0.7f + 0.3f * MathF.Sin(star.TwinklePhase + time * star.TwinkleRate);
            var alpha = air.StarVisibility * star.Brightness * twinkle;
            var size = star.Size * MathF.Max(1f, height / 540f);
            _canvas.FillRect(star.X * width, star.Y * skyHeight, size, size,
                Shade(LinearColor.FromHex("#dfe8ff"), alpha));
        }
    }

    private void DrawMoon(DayNightWorld world, float width, float height)
    {
        if (world.Moon.Elevation < -0.15f)
        {
            return;
        }
        var (x, y) = ArcPosition(world.Moon, width, height);
        var radius = height * 0.03f;
        _canvas.Glow(x, y, radius * 5f, Shade(LinearColor.FromHex("#8090c0"), 0.25f));
        _canvas.FillCircle(x, y, radius, Shade(LinearColor.FromHex("#e8ecff") * 0.9f));
    }

    private void DrawSun(DayNightWorld world, Atmosphere air, float width, float height)
    {
        if (world.Sun.Elevation < -0.15f || air.SunColor.Luminance <= 0.001f)
        {
            return;
        }
        var (x, y) = ArcPosition(world.Sun, width, height);
        var radius = height * 0.04f;

        // A wide, faint scattering glow that is strongest when the sun is low: the warm
        // band around a sunrise or sunset.
        var lowness = 1f - Math.Clamp(MathF.Abs(world.Sun.Elevation) / 0.4f, 0f, 1f);
        _canvas.Glow(x, y, height * (0.25f + 0.35f * lowness), Shade(air.SunColor * 0.5f, 0.35f + 0.4f * lowness));
        _canvas.Glow(x, y, radius * 3f, Shade(air.SunColor, 0.6f));
        _canvas.FillCircle(x, y, radius, Shade(air.SunColor + LinearColor.White * 0.3f));
    }

    private void DrawHills(Landscape landscape, Atmosphere air, float width, float height)
    {
        foreach (var layer in landscape.Hills)
        {
            // Aerial perspective: the farther the layer, the more it takes on the horizon color.
            var lit = LinearColor.Lerp(layer.Albedo * air.Ambient, air.SkyHorizon, layer.Haze);
            var color = Shade(lit);
            // Columns a few pixels wide, so the silhouette is smooth at any window size.
            var columns = Math.Max(layer.Heights.Count - 1, (int)(width / 3f));
            var columnWidth = width / columns;
            for (var c = 0; c < columns; c++)
            {
                var top = layer.TopAt((c + 0.5f) / columns) * height;
                _canvas.FillRect(c * columnWidth, top, columnWidth + 1, height - top, color);
            }
        }
    }

    private void DrawVillage(DayNightWorld world, Atmosphere air, float width, float height)
    {
        var landscape = world.Landscape;
        var lamps = world.Lamps;
        var unlitWindow = LinearColor.FromHex("#202430") * air.Ambient;

        foreach (var house in landscape.Houses)
        {
            var x = house.X * width;
            var w = house.Width * width;
            var baseY = landscape.Ground.TopAt(house.X + house.Width / 2) * height + house.Height * height * 0.15f;
            var top = baseY - house.Height * height;
            var roof = house.RoofHeight * height;
            _canvas.FillRect(x, top, w, baseY - top, Shade(house.Wall * air.Ambient));

            // A stepped roof made of three slabs, each narrower than the one below.
            for (var step = 0; step < 3; step++)
            {
                var inset = w * 0.12f * step;
                var slab = roof / 3f;
                _canvas.FillRect(x - w * 0.08f + inset, top - slab * (step + 1), w * 1.16f - 2 * inset, slab + 1, Shade(house.Roof * air.Ambient));
            }

            foreach (var index in house.WindowLamps)
            {
                var spec = landscape.Lamps[index];
                var lit = lamps.Brightness(index);
                var size = house.Height * height * 0.3f;
                var wx = spec.X * width;
                var wy = baseY - house.Height * height * 0.55f;
                _canvas.FillRect(wx - size / 2, wy - size / 2, size, size, Shade(unlitWindow + spec.Light * lit));
                if (lit > 0.01f)
                {
                    _canvas.Glow(wx, wy, size * 3f, Shade(spec.Light, 0.6f * lit));
                }
            }
        }

        for (var i = 0; i < landscape.Lamps.Count; i++)
        {
            var spec = landscape.Lamps[i];
            if (spec.Kind != LampKind.StreetLamp)
            {
                continue;
            }
            var lit = lamps.Brightness(i);
            var x = spec.X * width;
            var headY = spec.Y * height;
            var groundY = landscape.Ground.TopAt(spec.X) * height;
            var pole = MathF.Max(2f, width * 0.003f);
            _canvas.FillRect(x - pole / 2, headY, pole, groundY - headY + pole, Shade(LinearColor.FromHex("#303030") * air.Ambient));

            var head = height * 0.008f;
            _canvas.FillCircle(x, headY, head, Shade(LinearColor.FromHex("#404040") * air.Ambient + spec.Light * lit));
            if (lit > 0.01f)
            {
                _canvas.Glow(x, headY, height * 0.07f, Shade(spec.Light, 0.55f * lit));
                // The pool of light on the ground under the lamp.
                _canvas.Glow(x, groundY, height * 0.05f, Shade(spec.Light, 0.25f * lit));
            }
        }
    }

    /// <summary>
    /// The whole day at a glance along the bottom edge: the horizon color of every hour, the
    /// sunrise and sunset ticks, and a marker for now.
    /// </summary>
    private void DrawTimeline(DayNightWorld world, float width, float height)
    {
        const int Samples = 96;
        var strip = height * TimelineHeight;
        var top = height - strip;
        var sampleWidth = width / Samples;
        var track = world.Profile.Atmosphere;
        for (var i = 0; i < Samples; i++)
        {
            var hour = (i + 0.5) * 24.0 / Samples;
            var air = track.Evaluate(hour);
            var color = GradingEnabled ? air.Grade.Apply(air.SkyHorizon) : air.SkyHorizon;
            _canvas.FillRect(i * sampleWidth, top, sampleWidth + 1, strip, color.ToSrgb());
        }

        var tick = new Rgba(255, 255, 255, 140);
        foreach (var hour in new[] { world.Profile.SunriseHour, world.Profile.SunsetHour })
        {
            _canvas.FillRect((float)(hour / 24.0) * width - 1, top, 2, strip * 0.4f, tick);
        }

        var now = (float)(world.Clock.TimeOfDay / 24.0) * width;
        _canvas.FillRect(now - 2, top - strip * 0.3f, 4, strip * 1.3f, new Rgba(255, 255, 255));
    }

    private Rgba Shade(LinearColor color, float alpha = 1f) =>
        _grade.Apply(color).ToSrgb((byte)MathF.Round(Math.Clamp(alpha, 0f, 1f) * 255f));
}
