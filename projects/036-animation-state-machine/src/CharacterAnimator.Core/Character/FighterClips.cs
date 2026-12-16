using CharacterAnimator.Core.Clips;
using CharacterAnimator.Core.Poses;

namespace CharacterAnimator.Core.Character;

/// <summary>All of the fighter's animation data, authored as key poses in code.</summary>
public static class FighterClips
{
    /// <summary>Marker names that gameplay reacts to.</summary>
    public static class Markers
    {
        public const string Footstep = "Footstep";
        public const string Hit = "Hit";
        public const string Thud = "Thud";
    }

    /// <summary>The combat stance that one-shots start from and return to.</summary>
    private static readonly Pose Guard = Pose.Of(
        spine: 4, head: -2, frontShoulder: 18, frontElbow: 62, backShoulder: -8, backElbow: 40,
        frontHip: 14, frontKnee: 16, backHip: -12, backKnee: 10);

    public static readonly AnimationClip Idle = new("Idle", 2.2f, loops: true, new Keyframe[]
    {
        new(0f, Guard),
        new(0.5f, Pose.Of(
            spine: 8, head: -4, frontShoulder: 14, frontElbow: 70, backShoulder: -4, backElbow: 48,
            frontHip: 19, frontKnee: 27, backHip: -10, backKnee: 18)),
    });

    /// <summary>
    /// Walk and run both plant the front foot at 0 and the back foot at 0.5. That shared phase is
    /// what lets the blend tree mix them without the legs cancelling out.
    /// </summary>
    public static readonly AnimationClip Walk = new("Walk", 0.8f, loops: true, new Keyframe[]
    {
        new(0f, Pose.Of(
            spine: 4, frontShoulder: -22, frontElbow: 24, backShoulder: 24, backElbow: 30,
            frontHip: 26, frontKnee: 4, backHip: -24, backKnee: 12)),
        new(0.25f, Pose.Of(
            spine: 5, frontShoulder: 0, frontElbow: 28, backShoulder: 0, backElbow: 26,
            frontHip: 2, frontKnee: 8, backHip: 14, backKnee: 52)),
        new(0.5f, Pose.Of(
            spine: 4, frontShoulder: 24, frontElbow: 30, backShoulder: -22, backElbow: 24,
            frontHip: -24, frontKnee: 12, backHip: 26, backKnee: 4)),
        new(0.75f, Pose.Of(
            spine: 5, frontShoulder: 0, frontElbow: 26, backShoulder: 0, backElbow: 28,
            frontHip: 14, frontKnee: 52, backHip: 2, backKnee: 8)),
    }, new ClipEvent(Markers.Footstep, 0f), new ClipEvent(Markers.Footstep, 0.5f));

    public static readonly AnimationClip Run = new("Run", 0.52f, loops: true, new Keyframe[]
    {
        new(0f, Pose.Of(
            spine: 16, head: -8, frontShoulder: -52, frontElbow: 82, backShoulder: 48, backElbow: 92,
            frontHip: 44, frontKnee: 22, backHip: -36, backKnee: 42)),
        new(0.25f, Pose.Of(
            spine: 19, head: -10, frontShoulder: -4, frontElbow: 88, backShoulder: 2, backElbow: 86,
            frontHip: 0, frontKnee: 20, backHip: 32, backKnee: 104)),
        new(0.5f, Pose.Of(
            spine: 16, head: -8, frontShoulder: 48, frontElbow: 92, backShoulder: -52, backElbow: 82,
            frontHip: -36, frontKnee: 42, backHip: 44, backKnee: 22)),
        new(0.75f, Pose.Of(
            spine: 19, head: -10, frontShoulder: 2, frontElbow: 86, backShoulder: -4, backElbow: 88,
            frontHip: 32, frontKnee: 104, backHip: 0, backKnee: 20)),
    }, new ClipEvent(Markers.Footstep, 0f), new ClipEvent(Markers.Footstep, 0.5f));

    /// <summary>A bored stretch: rolls the shoulders and looks up.</summary>
    public static readonly AnimationClip Fidget = new("Fidget", 1.8f, loops: false, new Keyframe[]
    {
        new(0f, Guard),
        new(0.35f, Pose.Of(
            spine: -10, head: -16, frontShoulder: 150, frontElbow: 40, backShoulder: 160, backElbow: 34,
            frontHip: 8, frontKnee: 4, backHip: -8, backKnee: 4)),
        new(0.6f, Pose.Of(
            spine: -12, head: -20, frontShoulder: 165, frontElbow: 12, backShoulder: 170, backElbow: 14,
            frontHip: 8, frontKnee: 2, backHip: -8, backKnee: 2)),
        new(1f, Guard),
    });

    public static readonly AnimationClip Crouch = new("Crouch", 1.8f, loops: true, new Keyframe[]
    {
        new(0f, Pose.Of(
            spine: 30, head: -22, frontShoulder: 34, frontElbow: 70, backShoulder: 10, backElbow: 70,
            frontHip: 84, frontKnee: 112, backHip: 22, backKnee: 102)),
        new(0.5f, Pose.Of(
            spine: 34, head: -24, frontShoulder: 30, frontElbow: 76, backShoulder: 12, backElbow: 76,
            frontHip: 87, frontKnee: 117, backHip: 20, backKnee: 105)),
    });

    public static readonly AnimationClip Rise = new("Rise", 0.35f, loops: false, new Keyframe[]
    {
        new(0f, Pose.Of(
            spine: 10, frontShoulder: 70, frontElbow: 30, backShoulder: 60, backElbow: 30,
            frontHip: 30, frontKnee: 34, backHip: -18, backKnee: 22)),
        new(1f, Pose.Of(
            spine: 6, head: -6, frontShoulder: 128, frontElbow: 24, backShoulder: 104, backElbow: 30,
            frontHip: 62, frontKnee: 84, backHip: -6, backKnee: 44)),
    });

    public static readonly AnimationClip Fall = new("Fall", 0.5f, loops: true, new Keyframe[]
    {
        new(0f, Pose.Of(
            spine: 8, head: 8, frontShoulder: 92, frontElbow: 34, backShoulder: 112, backElbow: 26,
            frontHip: 34, frontKnee: 42, backHip: -14, backKnee: 34)),
        new(0.5f, Pose.Of(
            spine: 10, head: 10, frontShoulder: 106, frontElbow: 26, backShoulder: 98, backElbow: 34,
            frontHip: 30, frontKnee: 36, backHip: -18, backKnee: 40)),
    });

    public static readonly AnimationClip Land = new("Land", 0.32f, loops: false, new Keyframe[]
    {
        new(0f, Pose.Of(
            spine: 18, frontShoulder: 60, frontElbow: 40, backShoulder: 50, backElbow: 40,
            frontHip: 46, frontKnee: 62, backHip: 2, backKnee: 56)),
        new(0.3f, Pose.Of(
            spine: 34, head: -18, frontShoulder: 20, frontElbow: 46, backShoulder: -6, backElbow: 46,
            frontHip: 76, frontKnee: 102, backHip: 18, backKnee: 92)),
        new(1f, Guard),
    });

    /// <summary>First swing: an overhead chop.</summary>
    public static readonly AnimationClip Slash = new("Slash", 0.45f, loops: false, new Keyframe[]
    {
        new(0f, Pose.Of(
            spine: -8, head: 4, frontShoulder: 130, frontElbow: 70, backShoulder: 40, backElbow: 60,
            frontHip: 8, frontKnee: 14, backHip: -18, backKnee: 20)),
        new(0.2f, Pose.Of(
            spine: -14, head: 8, frontShoulder: 168, frontElbow: 70, backShoulder: 56, backElbow: 60,
            frontHip: 22, frontKnee: 34, backHip: -22, backKnee: 20)),
        new(0.42f, Pose.Of(
            spine: 24, head: -14, frontShoulder: 74, frontElbow: 4, backShoulder: -34, backElbow: 30,
            frontHip: 44, frontKnee: 44, backHip: -34, backKnee: 10)),
        new(0.65f, Pose.Of(
            spine: 28, head: -16, frontShoulder: 34, frontElbow: 8, backShoulder: -42, backElbow: 34,
            frontHip: 46, frontKnee: 50, backHip: -34, backKnee: 12)),
        new(1f, Guard),
    }, new ClipEvent(Markers.Hit, 0.36f));

    /// <summary>Second swing: rises from where the chop ended, so the combo reads as one motion.</summary>
    public static readonly AnimationClip Uppercut = new("Uppercut", 0.55f, loops: false, new Keyframe[]
    {
        new(0f, Pose.Of(
            spine: 30, head: -16, frontShoulder: 16, frontElbow: 12, backShoulder: -30, backElbow: 40,
            frontHip: 50, frontKnee: 62, backHip: -26, backKnee: 24)),
        new(0.18f, Pose.Of(
            spine: 36, head: -18, frontShoulder: -26, frontElbow: 16, backShoulder: 10, backElbow: 60,
            frontHip: 60, frontKnee: 80, backHip: -16, backKnee: 40)),
        new(0.42f, Pose.Of(
            spine: -6, head: 2, frontShoulder: 112, frontElbow: 4, backShoulder: -40, backElbow: 40,
            frontHip: 20, frontKnee: 10, backHip: -28, backKnee: 6)),
        new(0.65f, Pose.Of(
            spine: -12, head: 4, frontShoulder: 150, frontElbow: 10, backShoulder: -46, backElbow: 36,
            frontHip: 16, frontKnee: 8, backHip: -26, backKnee: 8)),
        new(1f, Guard),
    }, new ClipEvent(Markers.Hit, 0.36f));

    public static readonly AnimationClip Hurt = new("Hurt", 0.42f, loops: false, new Keyframe[]
    {
        new(0f, Pose.Of(
            tilt: -6, spine: -22, head: -22, frontShoulder: 60, frontElbow: 40, backShoulder: 40, backElbow: 40,
            frontHip: 24, frontKnee: 18, backHip: -18, backKnee: 28)),
        new(0.35f, Pose.Of(
            tilt: -10, spine: -26, head: -28, frontShoulder: 80, frontElbow: 30, backShoulder: 58, backElbow: 34,
            frontHip: 34, frontKnee: 20, backHip: -16, backKnee: 36)),
        new(1f, Guard),
    });

    /// <summary>Falls flat on the back and stays there: a one-shot holds its last key.</summary>
    public static readonly AnimationClip Death = new("Death", 0.9f, loops: false, new Keyframe[]
    {
        new(0f, Pose.Of(
            tilt: -6, spine: -18, head: -20, frontShoulder: 60, frontElbow: 30, backShoulder: 40, backElbow: 30,
            frontHip: 20, frontKnee: 30, backHip: -6, backKnee: 44)),
        new(0.35f, Pose.Of(
            tilt: -34, spine: -10, head: -10, frontShoulder: 96, frontElbow: 24, backShoulder: 80, backElbow: 24,
            frontHip: 34, frontKnee: 66, backHip: 14, backKnee: 80)),
        new(0.7f, Pose.Of(
            tilt: -88, head: 4, frontShoulder: 20, frontElbow: 10, backShoulder: 130, backElbow: 14,
            frontHip: 10, frontKnee: 22, backHip: 4, backKnee: 6)),
        new(1f, Pose.Of(
            tilt: -90, frontShoulder: -8, frontElbow: 8, backShoulder: 150, backElbow: 10,
            frontHip: 4, frontKnee: 8, backHip: 0, backKnee: 2)),
    }, new ClipEvent(Markers.Thud, 0.68f));
}
