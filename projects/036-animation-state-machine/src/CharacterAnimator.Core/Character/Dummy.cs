namespace CharacterAnimator.Core.Character;

/// <summary>A training dummy on a spring, here to show that damage lands on the clip's hit frame.</summary>
public sealed class Dummy
{
    private const float Stiffness = 220f;
    private const float Damping = 7f;
    private const float HitImpulse = 260f;

    private float _swayVelocity;

    public float X => 440f;
    public int Hits { get; private set; }

    /// <summary>Lean from upright in degrees, positive to the right.</summary>
    public float Sway { get; private set; }

    public void TakeHit(int direction)
    {
        Hits++;
        _swayVelocity += direction * HitImpulse;
    }

    public void Step(float dt)
    {
        // Semi-implicit Euler: updating velocity first keeps the spring stable.
        _swayVelocity += (-Stiffness * Sway - Damping * _swayVelocity) * dt;
        Sway += _swayVelocity * dt;
    }
}
