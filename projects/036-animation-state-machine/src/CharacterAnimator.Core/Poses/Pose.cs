using System.Runtime.CompilerServices;

namespace CharacterAnimator.Core.Poses;

/// <summary>
/// The animated degrees of freedom of the figure. "Front" limbs are the ones nearer the
/// viewer. All values are degrees; see <see cref="Figure"/> for what each angle means.
/// </summary>
public enum Channel
{
    /// <summary>Rotation of the whole body about the hips. Negative falls backward.</summary>
    BodyTilt,
    Spine,
    Head,
    FrontShoulder,
    FrontElbow,
    BackShoulder,
    BackElbow,
    FrontHip,
    FrontKnee,
    BackHip,
    BackKnee,
}

/// <summary>
/// One value per <see cref="Channel"/>, stored inline so sampling and blending poses every
/// step allocates nothing. Treat it as a value: copying a pose copies all of its angles.
/// </summary>
[InlineArray(ChannelCount)]
public struct Pose
{
    public const int ChannelCount = (int)Channel.BackKnee + 1;

    private float _first;

    /// <summary>Author a pose by naming only the channels that differ from standing straight.</summary>
    public static Pose Of(
        float tilt = 0f, float spine = 0f, float head = 0f,
        float frontShoulder = 0f, float frontElbow = 0f, float backShoulder = 0f, float backElbow = 0f,
        float frontHip = 0f, float frontKnee = 0f, float backHip = 0f, float backKnee = 0f)
    {
        Pose pose = default;
        pose[(int)Channel.BodyTilt] = tilt;
        pose[(int)Channel.Spine] = spine;
        pose[(int)Channel.Head] = head;
        pose[(int)Channel.FrontShoulder] = frontShoulder;
        pose[(int)Channel.FrontElbow] = frontElbow;
        pose[(int)Channel.BackShoulder] = backShoulder;
        pose[(int)Channel.BackElbow] = backElbow;
        pose[(int)Channel.FrontHip] = frontHip;
        pose[(int)Channel.FrontKnee] = frontKnee;
        pose[(int)Channel.BackHip] = backHip;
        pose[(int)Channel.BackKnee] = backKnee;
        return pose;
    }

    public readonly float Get(Channel channel) => this[(int)channel];

    /// <summary>
    /// Blend two poses channel by channel. This is a plain lerp, not a shortest-arc one:
    /// these are joint angles with limits, so "the short way round" could send an elbow
    /// through its own hyperextension. Clips are authored without wrap-around instead.
    /// </summary>
    public static Pose Lerp(in Pose a, in Pose b, float t)
    {
        Pose result = default;
        for (var i = 0; i < ChannelCount; i++)
        {
            result[i] = a[i] + (b[i] - a[i]) * t;
        }
        return result;
    }

    /// <summary>The largest per-channel difference in degrees: how big a pop between two poses would look.</summary>
    public static float MaxDifference(in Pose a, in Pose b)
    {
        var max = 0f;
        for (var i = 0; i < ChannelCount; i++)
        {
            max = MathF.Max(max, MathF.Abs(a[i] - b[i]));
        }
        return max;
    }
}
