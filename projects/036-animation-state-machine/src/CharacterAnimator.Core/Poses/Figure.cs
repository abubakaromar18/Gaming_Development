namespace CharacterAnimator.Core.Poses;

/// <summary>
/// Joint positions of the figure in world pixels, solved from a <see cref="Pose"/>.
/// The skeleton is fixed and hard-coded; general bone hierarchies are project 037's topic.
/// </summary>
/// <remarks>
/// Angle conventions, for a figure facing right: limbs at 0° hang straight down and positive
/// angles swing forward. Elbows flex the forearm forward and knees flex the shin backward, so
/// both joints only use positive values. Spine and head lean forward when positive.
/// </remarks>
public readonly record struct Figure(
    Vec2 Hips, Vec2 Neck, Vec2 HeadTop,
    Vec2 FrontElbow, Vec2 FrontHand, Vec2 BladeTip, Vec2 BackElbow, Vec2 BackHand,
    Vec2 FrontKnee, Vec2 FrontFoot, Vec2 BackKnee, Vec2 BackFoot)
{
    public const float ThighLength = 32f;
    public const float ShinLength = 32f;
    public const float TorsoLength = 42f;
    public const float HeadLength = 20f;
    public const float ArmLength = 22f;
    public const float BladeLength = 38f;

    /// <summary>Angle between forearm and blade: the wrist's fixed grip.</summary>
    private const float GripDegrees = 25f;

    /// <param name="pose">The joint angles.</param>
    /// <param name="ground">The point between the feet, as gameplay tracks it.</param>
    /// <param name="facing">+1 right, -1 left (mirrors the whole figure).</param>
    public static Figure Solve(in Pose pose, Vec2 ground, int facing)
    {
        if (facing is not (1 or -1))
        {
            throw new ArgumentOutOfRangeException(nameof(facing), facing, "Facing must be 1 or -1.");
        }

        // Solve around hips at the origin, then place the result on the ground.
        var tilt = pose.Get(Channel.BodyTilt);
        var lean = tilt + pose.Get(Channel.Spine);
        var neck = Up(lean, TorsoLength, facing);
        var headTop = neck + Up(lean + pose.Get(Channel.Head), HeadLength, facing);

        var (frontElbow, frontHand, forearm) = Arm(neck, pose.Get(Channel.FrontShoulder) - lean, pose.Get(Channel.FrontElbow), facing);
        var bladeTip = frontHand + Down(forearm + GripDegrees, BladeLength, facing);
        var (backElbow, backHand, _) = Arm(neck, pose.Get(Channel.BackShoulder) - lean, pose.Get(Channel.BackElbow), facing);
        var (frontKnee, frontFoot) = Leg(pose.Get(Channel.FrontHip) - tilt, pose.Get(Channel.FrontKnee), facing);
        var (backKnee, backFoot) = Leg(pose.Get(Channel.BackHip) - tilt, pose.Get(Channel.BackKnee), facing);

        // Rest whichever body point is lowest on the ground. Bending the knees therefore lowers
        // the hips and a lying body lies on the floor, without animating a height by hand.
        // Max() is continuous, so the hips never jump while two poses blend.
        var lowest = Math.Max(0f, Math.Max(neck.Y, headTop.Y));
        lowest = Math.Max(lowest, Math.Max(frontKnee.Y, frontFoot.Y));
        lowest = Math.Max(lowest, Math.Max(backKnee.Y, backFoot.Y));
        var hips = new Vec2(ground.X, ground.Y - lowest);

        return new Figure(
            hips, hips + neck, hips + headTop,
            hips + frontElbow, hips + frontHand, hips + bladeTip, hips + backElbow, hips + backHand,
            hips + frontKnee, hips + frontFoot, hips + backKnee, hips + backFoot);
    }

    private static (Vec2 Elbow, Vec2 Hand, float ForearmDegrees) Arm(Vec2 shoulder, float upperDegrees, float flex, int facing)
    {
        var elbow = shoulder + Down(upperDegrees, ArmLength, facing);
        var forearm = upperDegrees + flex;
        return (elbow, elbow + Down(forearm, ArmLength, facing), forearm);
    }

    private static (Vec2 Knee, Vec2 Foot) Leg(float thighDegrees, float flex, int facing)
    {
        var knee = Down(thighDegrees, ThighLength, facing);
        return (knee, knee + Down(thighDegrees - flex, ShinLength, facing));
    }

    private static Vec2 Down(float degrees, float length, int facing)
    {
        var (sin, cos) = MathF.SinCos(degrees * MathF.PI / 180f);
        return new Vec2(sin * length * facing, cos * length);
    }

    private static Vec2 Up(float degrees, float length, int facing)
    {
        var (sin, cos) = MathF.SinCos(degrees * MathF.PI / 180f);
        return new Vec2(sin * length * facing, -cos * length);
    }
}
