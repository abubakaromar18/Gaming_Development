namespace DayNight.Core.Time;

/// <summary>Blends two values; <c>t</c> runs from 0 (all <c>from</c>) to 1 (all <c>to</c>).</summary>
public delegate T Interpolator<T>(T from, T to, float t);

/// <summary>One authored value at an hour of the day.</summary>
public readonly record struct Keyframe<T>(double Hour, T Value);

public enum Easing
{
    /// <summary>Constant rate between keys. Visible "kinks" where the rate changes at a key.</summary>
    Linear,

    /// <summary>Smoothstep: eases out of and into each key, so there is no kink at the key.</summary>
    Smooth,
}

/// <summary>
/// Values keyed by hour on a 24-hour loop. Between two keys the track interpolates; after the
/// last key of the day it blends toward the first key of the next day, so 23:59 flows into
/// 00:01 with no seam. This is the core of time-of-day systems: artists author a handful of
/// moments (dawn, noon, dusk, night) and every other minute is derived.
/// </summary>
public sealed class KeyframeTrack<T>
{
    public const double HoursPerDay = 24.0;

    private readonly double[] _hours;
    private readonly T[] _values;
    private readonly Interpolator<T> _lerp;
    private readonly Easing _easing;

    public KeyframeTrack(IEnumerable<Keyframe<T>> keys, Interpolator<T> lerp, Easing easing = Easing.Smooth)
    {
        ArgumentNullException.ThrowIfNull(keys);
        _lerp = lerp ?? throw new ArgumentNullException(nameof(lerp));
        _easing = easing;

        var list = keys.ToList();
        if (list.Count == 0)
        {
            throw new ArgumentException("A track needs at least one keyframe.", nameof(keys));
        }
        for (var i = 0; i < list.Count; i++)
        {
            var hour = list[i].Hour;
            if (!double.IsFinite(hour) || hour < 0 || hour >= HoursPerDay)
            {
                throw new ArgumentOutOfRangeException(nameof(keys), $"Keyframe {i} is at hour {hour}; hours must be in [0, 24).");
            }
            if (i > 0 && hour <= list[i - 1].Hour)
            {
                throw new ArgumentException($"Keyframes must be in strictly increasing hour order (key {i} at {hour} follows {list[i - 1].Hour}).", nameof(keys));
            }
        }

        _hours = list.Select(k => k.Hour).ToArray();
        _values = list.Select(k => k.Value).ToArray();
    }

    public int Count => _hours.Length;

    public IEnumerable<Keyframe<T>> Keys => _hours.Select((h, i) => new Keyframe<T>(h, _values[i]));

    /// <summary>The value at any hour; hours outside [0, 24) wrap around the day.</summary>
    public T Evaluate(double hour)
    {
        if (_hours.Length == 1)
        {
            return _values[0];
        }

        var h = Wrap(hour);

        // Index of the last key at or before h, or -1 if h is before the first key of the day.
        var search = Array.BinarySearch(_hours, h);
        var prev = search >= 0 ? search : ~search - 1;
        if (prev < 0)
        {
            prev = _hours.Length - 1; // Still in the span that started with yesterday's last key.
        }
        var next = (prev + 1) % _hours.Length;

        var start = _hours[prev];
        var span = _hours[next] - start;
        if (span <= 0)
        {
            span += HoursPerDay; // The span that crosses midnight.
        }
        var elapsed = h - start;
        if (elapsed < 0)
        {
            elapsed += HoursPerDay;
        }

        var t = (float)(elapsed / span);
        return _lerp(_values[prev], _values[next], Ease(t));
    }

    /// <summary>Maps any hour (negative, or past midnight) into [0, 24).</summary>
    public static double Wrap(double hour)
    {
        if (!double.IsFinite(hour))
        {
            throw new ArgumentOutOfRangeException(nameof(hour), "Hour must be a finite number.");
        }
        var h = hour % HoursPerDay;
        if (h < 0)
        {
            h += HoursPerDay;
        }
        // -1e-17 % 24 + 24 rounds to exactly 24.0; fold it back into the range.
        return h >= HoursPerDay ? 0.0 : h;
    }

    private float Ease(float t) => _easing switch
    {
        Easing.Smooth => t * t * (3f - 2f * t),
        _ => t,
    };
}
