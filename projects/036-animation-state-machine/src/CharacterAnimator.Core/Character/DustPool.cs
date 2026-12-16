using CharacterAnimator.Core.Poses;

namespace CharacterAnimator.Core.Character;

/// <summary>Small fixed pool of fading dust specks; new ones overwrite the oldest.</summary>
public sealed class DustPool
{
    public const float LifeSeconds = 0.45f;

    private readonly Speck[] _specks = new Speck[64];
    private readonly Random _random;
    private int _next;

    public DustPool(Random random) => _random = random ?? throw new ArgumentNullException(nameof(random));

    public record struct Speck(Vec2 Position, Vec2 Velocity, float Life);

    public ReadOnlySpan<Speck> Specks => _specks;

    public void Burst(Vec2 at, int count, float strength)
    {
        for (var i = 0; i < count; i++)
        {
            var velocity = new Vec2((_random.NextSingle() * 2f - 1f) * strength, -_random.NextSingle() * strength * 0.6f);
            _specks[_next] = new Speck(at, velocity, LifeSeconds);
            _next = (_next + 1) % _specks.Length;
        }
    }

    public void Step(float dt)
    {
        foreach (ref var speck in _specks.AsSpan())
        {
            if (speck.Life > 0f)
            {
                speck.Life -= dt;
                speck.Position += speck.Velocity * dt;
            }
        }
    }
}
