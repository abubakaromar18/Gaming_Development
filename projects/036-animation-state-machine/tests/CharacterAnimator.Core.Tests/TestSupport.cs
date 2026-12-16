using CharacterAnimator.Core.Clips;
using CharacterAnimator.Core.Poses;
using CharacterAnimator.Core.Rendering;
using CharacterAnimator.Core.StateMachine;

namespace CharacterAnimator.Core.Tests;

/// <summary>
/// Minimal clips whose pose is a single recognisable number: the spine angle. Blend results can
/// then be checked by arithmetic.
/// </summary>
internal static class TestClips
{
    public static AnimationClip Constant(string name, float spine, float duration = 1f, bool loops = true, params ClipEvent[] events) =>
        new(name, duration, loops, new[] { new Keyframe(0f, Pose.Of(spine: spine)) }, events);

    public static float Spine(this Animator animator) => animator.Pose.Get(Channel.Spine);

    /// <summary>Step repeatedly and return how many steps it took to reach a state.</summary>
    public static int StepUntil(this Animator animator, string state, float dt, int maxSteps = 10_000)
    {
        for (var i = 1; i <= maxSteps; i++)
        {
            animator.Step(dt);
            if (animator.CurrentState.Name == state)
            {
                return i;
            }
        }
        throw new InvalidOperationException($"'{state}' was not reached in {maxSteps} steps.");
    }

    public static int CountMarkers(this Animator animator, string marker) => animator.Events.Count(e => e.Marker == marker);
}

internal sealed class RecordingCanvas : ICanvas
{
    public int Rects { get; private set; }
    public int Lines { get; private set; }
    public bool AllFinite { get; private set; } = true;

    public void FillRect(float x, float y, float width, float height, Rgba color)
    {
        Rects++;
        AllFinite &= float.IsFinite(x + y + width + height);
    }

    public void DrawLine(Vec2 from, Vec2 to, float thickness, Rgba color)
    {
        Lines++;
        AllFinite &= float.IsFinite(from.X + from.Y + to.X + to.Y + thickness);
    }
}
