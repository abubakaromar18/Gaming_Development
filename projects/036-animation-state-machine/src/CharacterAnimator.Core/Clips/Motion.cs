using CharacterAnimator.Core.Poses;

namespace CharacterAnimator.Core.Clips;

/// <summary>
/// What a state plays: one clip, or several blended by a parameter. The state machine only
/// sees this type, so new kinds of motion don't touch any transition logic. The
/// <c>blend</c> argument is the current value of <see cref="BlendParameter"/>.
/// </summary>
public abstract class Motion
{
    /// <summary>The float parameter that drives the blend, or null if there is none.</summary>
    public virtual string? BlendParameter => null;

    public abstract bool Loops { get; }

    /// <summary>Seconds for one cycle at this blend value.</summary>
    public abstract float DurationAt(float blend);

    public abstract Pose Sample(double normalizedTime, float blend);

    /// <summary>The clip with the most weight. Only its events fire, so a half-walk, half-run step makes one footstep.</summary>
    public abstract AnimationClip DominantClip(float blend);
}

/// <summary>A motion that is just one clip.</summary>
public sealed class ClipMotion : Motion
{
    private readonly AnimationClip _clip;

    public ClipMotion(AnimationClip clip) => _clip = clip ?? throw new ArgumentNullException(nameof(clip));

    public override bool Loops => _clip.Loops;
    public override float DurationAt(float blend) => _clip.Duration;
    public override Pose Sample(double normalizedTime, float blend) => _clip.Sample(normalizedTime);
    public override AnimationClip DominantClip(float blend) => _clip;
}

/// <summary>
/// A 1D blend tree: clips placed along a parameter axis, blending the two neighbours of the
/// current value. All clips share one normalized time and the cycle length is blended too, so
/// the feet stay in phase while a walk speeds up into a run.
/// </summary>
public sealed class BlendTree1D : Motion
{
    private readonly (float Threshold, AnimationClip Clip)[] _children;

    public BlendTree1D(string parameter, params (float Threshold, AnimationClip Clip)[] children)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(parameter);
        ArgumentNullException.ThrowIfNull(children);
        if (children.Length < 2)
        {
            throw new ArgumentException("A blend tree needs at least two clips.", nameof(children));
        }
        for (var i = 0; i < children.Length; i++)
        {
            ArgumentNullException.ThrowIfNull(children[i].Clip, nameof(children));
            if (!float.IsFinite(children[i].Threshold) || (i > 0 && children[i].Threshold <= children[i - 1].Threshold))
            {
                throw new ArgumentException("Blend tree thresholds must be finite and strictly increasing.", nameof(children));
            }
            if (children[i].Clip.Loops != children[0].Clip.Loops)
            {
                throw new ArgumentException("A blend tree can't mix looping and one-shot clips.", nameof(children));
            }
        }
        BlendParameter = parameter;
        _children = (ValueTuple<float, AnimationClip>[])children.Clone();
    }

    public override string BlendParameter { get; }
    public override bool Loops => _children[0].Clip.Loops;

    public override float DurationAt(float blend)
    {
        var (low, high, t) = Locate(blend);
        return low.Duration + (high.Duration - low.Duration) * t;
    }

    public override Pose Sample(double normalizedTime, float blend)
    {
        var (low, high, t) = Locate(blend);
        return t switch
        {
            0f => low.Sample(normalizedTime),
            1f => high.Sample(normalizedTime),
            _ => Pose.Lerp(low.Sample(normalizedTime), high.Sample(normalizedTime), t),
        };
    }

    public override AnimationClip DominantClip(float blend)
    {
        var (low, high, t) = Locate(blend);
        return t < 0.5f ? low : high;
    }

    /// <summary>The neighbouring clips and the weight of the higher one; clamps outside the axis.</summary>
    private (AnimationClip Low, AnimationClip High, float T) Locate(float value)
    {
        var i = 0;
        while (i < _children.Length - 2 && value > _children[i + 1].Threshold)
        {
            i++;
        }
        var (lowAt, low) = _children[i];
        var (highAt, high) = _children[i + 1];
        return (low, high, Math.Clamp((value - lowAt) / (highAt - lowAt), 0f, 1f));
    }
}
