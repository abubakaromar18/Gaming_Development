namespace CharacterAnimator.Core.Poses;

/// <summary>A 2D vector in pixels, +Y down. Defined here so the core needs no framework.</summary>
public readonly record struct Vec2(float X, float Y)
{
    public static Vec2 operator +(Vec2 a, Vec2 b) => new(a.X + b.X, a.Y + b.Y);
    public static Vec2 operator -(Vec2 a, Vec2 b) => new(a.X - b.X, a.Y - b.Y);
    public static Vec2 operator *(Vec2 v, float s) => new(v.X * s, v.Y * s);

    public float Length => MathF.Sqrt(X * X + Y * Y);
}
