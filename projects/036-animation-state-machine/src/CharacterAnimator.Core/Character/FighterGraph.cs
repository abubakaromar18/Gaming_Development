using CharacterAnimator.Core.Clips;
using CharacterAnimator.Core.StateMachine;

namespace CharacterAnimator.Core.Character;

/// <summary>
/// The fighter's animation graph. This is the file a designer would tune: every state, rule and
/// blend time is here, and none of it is in <see cref="Fighter"/>.
/// </summary>
public static class FighterGraph
{
    public static class Params
    {
        public const string Speed = "Speed";
        public const string VelocityY = "VelocityY";
        public const string Grounded = "Grounded";
        public const string Crouching = "Crouching";
        public const string Alive = "Alive";
        public const string Attack = "Attack";
        public const string Hurt = "Hurt";
        public const string Fidget = "Fidget";
    }

    public static class States
    {
        public const string Locomotion = "Locomotion";
        public const string Fidget = "Fidget";
        public const string Crouch = "Crouch";
        public const string Rise = "Rise";
        public const string Fall = "Fall";
        public const string Land = "Land";
        public const string Slash = "Slash";
        public const string Uppercut = "Uppercut";
        public const string Hurt = "Hurt";
        public const string Death = "Death";
    }

    /// <summary>Tag of states in which the fighter can't walk or jump.</summary>
    public const string RootedTag = "Rooted";

    /// <summary>Ground speeds that match the stride of the clips, so the feet don't slide.</summary>
    public const float WalkSpeed = 130f;
    public const float RunSpeed = 340f;

    /// <summary>Below this speed the fighter counts as standing.</summary>
    private const float StandingSpeed = 10f;

    /// <summary>
    /// Vertical speed (+Y is down) that separates a take-off from a drop. Slightly negative, because
    /// on the first step off a ledge the speed is still exactly 0 and that must count as falling.
    /// </summary>
    private const float TakeOffSpeed = -1f;

    public static AnimatorDefinition Build()
    {
        var graph = new AnimatorBuilder()
            .Float(Params.Speed)
            .Float(Params.VelocityY)
            .Bool(Params.Grounded, true)
            .Bool(Params.Crouching)
            .Bool(Params.Alive, true)
            .Trigger(Params.Attack, bufferSeconds: 0.25f)
            .Trigger(Params.Hurt)
            .Trigger(Params.Fidget)
            .State(States.Locomotion, new BlendTree1D(
                Params.Speed, (0f, FighterClips.Idle), (WalkSpeed, FighterClips.Walk), (RunSpeed, FighterClips.Run)))
            .State(States.Fidget, FighterClips.Fidget)
            .State(States.Crouch, FighterClips.Crouch)
            .State(States.Rise, FighterClips.Rise)
            .State(States.Fall, FighterClips.Fall)
            .State(States.Land, FighterClips.Land)
            .State(States.Slash, FighterClips.Slash, tag: RootedTag)
            .State(States.Uppercut, FighterClips.Uppercut, tag: RootedTag)
            .State(States.Hurt, FighterClips.Hurt, tag: RootedTag)
            .State(States.Death, FighterClips.Death, tag: RootedTag);

        // Reactions come first and can cut into anything. Death outranks Hurt by being declared first.
        graph.AnyStateTransition(States.Death).WhenFalse(Params.Alive).BlendOver(0.08f);
        graph.AnyStateTransition(States.Hurt).WhenTriggered(Params.Hurt).WhenTrue(Params.Alive).BlendOver(0.04f).AllowSelf();

        // Every state the fighter can act from shares the same exits. Leaving the ground outranks
        // attacking, and a take-off is fast because the player is waiting for it.
        foreach (var ready in new[] { States.Locomotion, States.Fidget, States.Crouch, States.Land })
        {
            graph.Transition(ready, States.Rise).WhenFalse(Params.Grounded).WhenAtMost(Params.VelocityY, TakeOffSpeed).BlendOver(0.05f);
            graph.Transition(ready, States.Fall).WhenFalse(Params.Grounded).WhenGreater(Params.VelocityY, TakeOffSpeed).BlendOver(0.2f);
            graph.Transition(ready, States.Slash).WhenTriggered(Params.Attack).BlendOver(0.05f);
        }

        graph.Transition(States.Locomotion, States.Crouch).WhenTrue(Params.Crouching).BlendOver(0.12f);
        graph.Transition(States.Crouch, States.Locomotion).WhenFalse(Params.Crouching).BlendOver(0.16f);

        graph.Transition(States.Locomotion, States.Fidget)
            .WhenTriggered(Params.Fidget).WhenAtMost(Params.Speed, StandingSpeed).BlendOver(0.3f, BlendCurve.SmoothStep);
        graph.Transition(States.Fidget, States.Crouch).WhenTrue(Params.Crouching).BlendOver(0.15f);
        graph.Transition(States.Fidget, States.Locomotion).WhenGreater(Params.Speed, StandingSpeed).BlendOver(0.15f);
        graph.Transition(States.Fidget, States.Locomotion).AfterExitTime(0.9f).BlendOver(0.25f, BlendCurve.SmoothStep);

        graph.Transition(States.Rise, States.Land).WhenTrue(Params.Grounded).BlendOver(0.05f);
        graph.Transition(States.Rise, States.Fall).WhenGreater(Params.VelocityY, TakeOffSpeed).BlendOver(0.18f, BlendCurve.SmoothStep);
        graph.Transition(States.Fall, States.Land).WhenTrue(Params.Grounded).BlendOver(0.05f);

        // A landing plays out if you stand still but lets go early if you keep moving.
        graph.Transition(States.Land, States.Locomotion).AfterExitTime(0.25f).WhenGreater(Params.Speed, StandingSpeed).BlendOver(0.14f);
        graph.Transition(States.Land, States.Crouch).AfterExitTime(0.3f).WhenTrue(Params.Crouching).BlendOver(0.12f);
        graph.Transition(States.Land, States.Locomotion).AfterExitTime(0.8f).BlendOver(0.15f);

        // The combo window: from 50% of the first swing, a buffered attack chains into the second.
        graph.Transition(States.Slash, States.Uppercut).AfterExitTime(0.5f).WhenTriggered(Params.Attack).BlendOver(0.07f);
        graph.Transition(States.Slash, States.Locomotion).AfterExitTime(0.85f).BlendOver(0.16f, BlendCurve.SmoothStep);
        graph.Transition(States.Uppercut, States.Locomotion).AfterExitTime(0.85f).BlendOver(0.18f, BlendCurve.SmoothStep);

        graph.Transition(States.Hurt, States.Fall).AfterExitTime(0.5f).WhenFalse(Params.Grounded).BlendOver(0.15f);
        graph.Transition(States.Hurt, States.Locomotion).AfterExitTime(0.75f).BlendOver(0.15f);

        // Getting up is a slow blend out of the final pose instead of a clip of its own.
        graph.Transition(States.Death, States.Locomotion).WhenTrue(Params.Alive).BlendOver(0.6f, BlendCurve.SmoothStep);

        return graph.Build();
    }
}
