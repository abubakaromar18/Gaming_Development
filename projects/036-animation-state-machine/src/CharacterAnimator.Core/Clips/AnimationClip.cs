using CharacterAnimator.Core.Poses;

namespace CharacterAnimator.Core.Clips;

/// <summary>A pose at a normalized time (0 = clip start, 1 = clip end).</summary>
public readonly record struct Keyframe(float Time, Pose Pose);

/// <summary>A named marker at a normalized time, e.g. the frame a sword swing connects.</summary>
public readonly record struct ClipEvent(string Name, float Time);

/// <summary>
/// Immutable keyframed animation. Times are normalized so clips of different lengths can be
/// phase-aligned in a blend tree: 0.5 is "other foot forward" in both walk and run.
/// </summary>
public sealed class AnimationClip
{
    private readonly Keyframe[] _keys;
    private readonly Pose[] _tangents;
    private readonly ClipEvent[] _events;

    /// <param name="name">Name for diagnostics and the HUD.</param>
    /// <param name="duration">Length in seconds.</param>
    /// <param name="loops">
    /// Looping clips blend from the last key back to the first, so don't repeat the first pose
    /// at time 1. Non-looping clips hold their last key.
    /// </param>
    /// <param name="keys">Keyframes in strictly increasing time order; the first must be at 0.</param>
    /// <param name="events">Markers in any order.</param>
    public AnimationClip(string name, float duration, bool loops, IEnumerable<Keyframe> keys, params ClipEvent[] events)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(name);
        ArgumentNullException.ThrowIfNull(keys);
        ArgumentNullException.ThrowIfNull(events);
        if (!(duration > 0f) || !float.IsFinite(duration))
        {
            throw new ArgumentOutOfRangeException(nameof(duration), duration, $"Clip '{name}' needs a positive, finite duration.");
        }

        _keys = keys.ToArray();
        if (_keys.Length == 0 || _keys[0].Time != 0f)
        {
            throw new ArgumentException($"Clip '{name}' needs a first key at time 0.", nameof(keys));
        }
        for (var i = 1; i < _keys.Length; i++)
        {
            if (!(_keys[i].Time > _keys[i - 1].Time))
            {
                throw new ArgumentException($"Clip '{name}' has keys out of order at index {i}.", nameof(keys));
            }
        }
        var lastTime = _keys[^1].Time;
        if (lastTime > 1f || (loops && lastTime >= 1f))
        {
            throw new ArgumentException($"Clip '{name}' has a key at {lastTime}, outside [0, 1{(loops ? ")" : "]")}.", nameof(keys));
        }
        foreach (var e in events)
        {
            if (string.IsNullOrWhiteSpace(e.Name) || !(e.Time >= 0f) || e.Time > 1f || (loops && e.Time >= 1f))
            {
                throw new ArgumentException($"Clip '{name}' has an invalid event '{e.Name}' at {e.Time}.", nameof(events));
            }
        }

        Name = name;
        Duration = duration;
        Loops = loops;
        _events = events.OrderBy(e => e.Time).ToArray();
        _tangents = BuildTangents();
    }

    public string Name { get; }
    public float Duration { get; }
    public bool Loops { get; }

    /// <summary>Markers sorted by time.</summary>
    public ReadOnlySpan<ClipEvent> Events => _events;

    /// <summary>
    /// Sample at a normalized time that keeps counting past 1: looping clips wrap it,
    /// others clamp it.
    /// </summary>
    public Pose Sample(double normalizedTime)
    {
        var t = Loops
            ? (float)(normalizedTime - Math.Floor(normalizedTime))
            : (float)Math.Clamp(normalizedTime, 0.0, 1.0);

        var i = _keys.Length - 1;
        while (i > 0 && _keys[i].Time > t)
        {
            i--;
        }
        if (i == _keys.Length - 1 && (!Loops || _keys.Length == 1))
        {
            return _keys[i].Pose;
        }

        var next = (i + 1) % _keys.Length;
        var span = Span(i);
        var u = (t - _keys[i].Time) / span;
        return Hermite(_keys[i].Pose, _tangents[i], _keys[next].Pose, _tangents[next], span, u);
    }

    /// <summary>Time from key <paramref name="i"/> to the next, wrapping around the loop seam.</summary>
    private float Span(int i) => i + 1 < _keys.Length
        ? _keys[i + 1].Time - _keys[i].Time
        : 1f - _keys[i].Time + _keys[0].Time;

    /// <summary>
    /// Monotone cubic (PCHIP) tangents. Linear interpolation makes limbs change direction
    /// abruptly at every key; Catmull-Rom is smooth but overshoots, which bends knees the wrong
    /// way near 0°. This keeps the curve smooth and never outside the range of adjacent keys.
    /// </summary>
    private Pose[] BuildTangents()
    {
        var tangents = new Pose[_keys.Length];
        if (_keys.Length == 1)
        {
            return tangents;
        }
        for (var i = 0; i < _keys.Length; i++)
        {
            if (!Loops && (i == 0 || i == _keys.Length - 1))
            {
                continue; // Flat ends: a one-shot eases out of its first pose and into its last.
            }
            var previous = (i - 1 + _keys.Length) % _keys.Length;
            var next = (i + 1) % _keys.Length;
            var before = Span(previous);
            var after = Span(i);
            for (var c = 0; c < Pose.ChannelCount; c++)
            {
                var slopeIn = (_keys[i].Pose[c] - _keys[previous].Pose[c]) / before;
                var slopeOut = (_keys[next].Pose[c] - _keys[i].Pose[c]) / after;
                if (slopeIn * slopeOut > 0f)
                {
                    // Weighted harmonic mean (Fritsch–Butland).
                    var w1 = 2f * after + before;
                    var w2 = after + 2f * before;
                    tangents[i][c] = (w1 + w2) / (w1 / slopeIn + w2 / slopeOut);
                }
            }
        }
        return tangents;
    }

    private static Pose Hermite(in Pose a, in Pose tangentA, in Pose b, in Pose tangentB, float span, float u)
    {
        var u2 = u * u;
        var u3 = u2 * u;
        var h00 = 2f * u3 - 3f * u2 + 1f;
        var h10 = (u3 - 2f * u2 + u) * span;
        var h01 = 1f - h00;
        var h11 = (u3 - u2) * span;
        Pose result = default;
        for (var c = 0; c < Pose.ChannelCount; c++)
        {
            result[c] = h00 * a[c] + h10 * tangentA[c] + h01 * b[c] + h11 * tangentB[c];
        }
        return result;
    }
}
