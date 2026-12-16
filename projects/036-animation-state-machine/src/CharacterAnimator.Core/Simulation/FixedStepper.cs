namespace CharacterAnimator.Core.Simulation;

/// <summary>
/// Fixed-timestep accumulator (see project 001). Exit times, trigger buffers and hit frames are
/// all decided on step boundaries, so a constant step makes them land identically at 30 and
/// 240 fps. At 120 Hz the motion is smooth enough to draw the latest step without interpolation.
/// </summary>
public sealed class FixedStepper
{
    public const float StepSeconds = 1f / 120f;

    /// <summary>Surplus time beyond this many steps is dropped, so one slow frame can't snowball.</summary>
    public const int MaxStepsPerFrame = 12;

    private float _accumulator;

    /// <summary>Add a frame's elapsed time and return how many steps to run now.</summary>
    public int Advance(float frameSeconds)
    {
        if (!(frameSeconds >= 0f))
        {
            throw new ArgumentOutOfRangeException(nameof(frameSeconds), frameSeconds, "Frame time can't be negative.");
        }
        _accumulator += MathF.Min(frameSeconds, StepSeconds * MaxStepsPerFrame);
        var steps = Math.Min((int)(_accumulator / StepSeconds), MaxStepsPerFrame);
        _accumulator = MathF.Max(0f, _accumulator - steps * StepSeconds);
        return steps;
    }
}
