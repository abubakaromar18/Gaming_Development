namespace CharacterAnimator.Core.Character;

/// <summary>Device-independent input. "Pressed" fields are true only on the frame of the press.</summary>
public readonly record struct FighterInput(
    float MoveX = 0f,
    bool Run = false,
    bool Crouch = false,
    bool JumpPressed = false,
    bool AttackPressed = false,
    bool HurtPressed = false,
    bool ToggleAlivePressed = false)
{
    /// <summary>
    /// This frame's input plus any presses that no simulation step has seen yet. Without it, a
    /// press in a frame too short to run a step would be lost.
    /// </summary>
    public FighterInput WithPressesFrom(in FighterInput pending) => this with
    {
        JumpPressed = JumpPressed || pending.JumpPressed,
        AttackPressed = AttackPressed || pending.AttackPressed,
        HurtPressed = HurtPressed || pending.HurtPressed,
        ToggleAlivePressed = ToggleAlivePressed || pending.ToggleAlivePressed,
    };

    /// <summary>Held buttons only, so that a press acts in exactly one step.</summary>
    public FighterInput WithoutPresses() => new(MoveX, Run, Crouch);
}
