using CharacterAnimator.Core.Poses;
using CharacterAnimator.Core.StateMachine;
using Params = CharacterAnimator.Core.Character.FighterGraph.Params;

namespace CharacterAnimator.Core.Character;

/// <summary>
/// The playable character. Movement and animation talk through a narrow interface: the fighter
/// writes facts into the animator's parameters, and reads back only the current state's tag and
/// the events. It never asks for an animation by name.
/// </summary>
public sealed class Fighter
{
    private const float Acceleration = 1400f;
    private const float AirAcceleration = 700f;
    private const float Gravity = 1700f;
    private const float JumpSpeed = 620f;
    private const float KnockbackSpeed = 190f;
    private const float BodyHalfWidth = 20f;
    private const float MinFidgetDelay = 4f;
    private const float MaxFidgetDelay = 8f;

    private readonly Random _random;
    private Vec2 _velocity;
    private bool _alive = true;
    private float _fidgetCountdown;

    public Fighter(AnimatorDefinition graph, Vec2 spawn, Random random)
    {
        _random = random ?? throw new ArgumentNullException(nameof(random));
        Animator = new Animator(graph);
        Feet = spawn;
        _fidgetCountdown = NextFidgetDelay();
    }

    public Animator Animator { get; }
    public Vec2 Feet { get; private set; }
    public Vec2 Velocity => _velocity;
    public int Facing { get; private set; } = 1;
    public bool Grounded { get; private set; } = true;

    private bool Rooted => Animator.CurrentState.Tag == FighterGraph.RootedTag;

    public void Step(in FighterInput input, float dt)
    {
        ApplyActions(input);
        Move(input, dt);
        CountDownFidget(dt);

        var parameters = Animator.Parameters;
        parameters.SetFloat(Params.Speed, MathF.Abs(_velocity.X));
        parameters.SetFloat(Params.VelocityY, _velocity.Y);
        parameters.SetBool(Params.Grounded, Grounded);
        parameters.SetBool(Params.Crouching, input.Crouch);
        parameters.SetBool(Params.Alive, _alive);
        Animator.Step(dt);
    }

    private void ApplyActions(in FighterInput input)
    {
        var parameters = Animator.Parameters;
        if (input.ToggleAlivePressed)
        {
            _alive = !_alive;
        }
        if (!_alive)
        {
            return;
        }
        if (input.HurtPressed)
        {
            parameters.SetTrigger(Params.Hurt);
            parameters.ResetTrigger(Params.Attack); // Being hit cancels a buffered attack.
            _velocity = _velocity with { X = -Facing * KnockbackSpeed };
        }
        else if (input.AttackPressed)
        {
            parameters.SetTrigger(Params.Attack);
        }
        if (input.JumpPressed && Grounded && !Rooted)
        {
            _velocity = _velocity with { Y = -JumpSpeed };
            Grounded = false;
        }
    }

    private void Move(in FighterInput input, float dt)
    {
        var move = Rooted || !_alive || (input.Crouch && Grounded) ? 0f : Math.Clamp(input.MoveX, -1f, 1f);
        if (move != 0f)
        {
            Facing = MathF.Sign(move);
        }
        var target = move * (input.Run ? FighterGraph.RunSpeed : FighterGraph.WalkSpeed);
        var maxChange = (Grounded ? Acceleration : AirAcceleration) * dt;
        var vx = _velocity.X + Math.Clamp(target - _velocity.X, -maxChange, maxChange);
        var vy = Grounded ? 0f : _velocity.Y + Gravity * dt;

        var surface = Stage.GroundBelow(Feet);
        var x = Math.Clamp(Feet.X + vx * dt, BodyHalfWidth, Stage.Width - BodyHalfWidth);
        var y = Feet.Y + vy * dt;
        if (Grounded)
        {
            // Walked off the ledge? The surface under the new position is then lower.
            Grounded = Stage.GroundBelow(new Vec2(x, y)) <= y;
        }
        else if (vy >= 0f && y >= surface)
        {
            y = surface;
            vy = 0f;
            Grounded = true;
        }
        Feet = new Vec2(x, y);
        _velocity = new Vec2(vx, vy);
    }

    /// <summary>After standing around for a random while, ask for the bored animation.</summary>
    private void CountDownFidget(float dt)
    {
        if (_velocity != default || Animator.CurrentState.Name != FighterGraph.States.Locomotion)
        {
            _fidgetCountdown = MathF.Max(_fidgetCountdown, MinFidgetDelay);
            return;
        }
        _fidgetCountdown -= dt;
        if (_fidgetCountdown <= 0f)
        {
            Animator.Parameters.SetTrigger(Params.Fidget);
            _fidgetCountdown = NextFidgetDelay();
        }
    }

    private float NextFidgetDelay() => MinFidgetDelay + _random.NextSingle() * (MaxFidgetDelay - MinFidgetDelay);
}
