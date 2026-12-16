using CharacterAnimator.Core.Poses;

namespace CharacterAnimator.Core.Character;

/// <summary>A flat floor with one ledge to jump onto and walk off. The ledge only blocks from above.</summary>
public static class Stage
{
    public const float Width = 960f;
    public const float FloorY = 500f;
    public const float LedgeLeft = 600f;
    public const float LedgeRight = 820f;
    public const float LedgeY = FloorY - 76f;

    /// <summary>The highest surface at or below this point.</summary>
    public static float GroundBelow(Vec2 feet) =>
        feet.X >= LedgeLeft && feet.X <= LedgeRight && feet.Y <= LedgeY ? LedgeY : FloorY;
}
