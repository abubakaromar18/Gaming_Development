using CharacterAnimator.Core.Character;
using Microsoft.Xna.Framework.Input;

namespace CharacterAnimator.Desktop;

/// <summary>Commands for the demo itself rather than the character.</summary>
public readonly record struct HostCommands(bool ToggleBlending, bool ToggleSlowMotion, bool Quit);

/// <summary>Turns keyboard and gamepad state into <see cref="FighterInput"/>, including edge detection.</summary>
public sealed class DeviceInput
{
    private const float StickDeadzone = 0.25f;

    private KeyboardState _previousKeys;
    private GamePadState _previousPad;

    public (FighterInput Input, HostCommands Commands) Poll(KeyboardState keys, GamePadState pad)
    {
        var moveX = (IsDown(keys, Keys.Right, Keys.D) ? 1f : 0f) - (IsDown(keys, Keys.Left, Keys.A) ? 1f : 0f);
        var stick = pad.ThumbSticks.Left;
        if (MathF.Abs(stick.X) > StickDeadzone)
        {
            moveX = stick.X;
        }

        var input = new FighterInput(
            moveX,
            Run: IsDown(keys, Keys.LeftShift, Keys.RightShift) || pad.IsButtonDown(Buttons.RightTrigger),
            Crouch: IsDown(keys, Keys.Down, Keys.S) || stick.Y < -0.6f,
            JumpPressed: Pressed(keys, Keys.Space) || Pressed(pad, Buttons.A),
            AttackPressed: Pressed(keys, Keys.J) || Pressed(pad, Buttons.X),
            HurtPressed: Pressed(keys, Keys.H) || Pressed(pad, Buttons.B),
            ToggleAlivePressed: Pressed(keys, Keys.K) || Pressed(pad, Buttons.Y));
        var commands = new HostCommands(
            ToggleBlending: Pressed(keys, Keys.B),
            ToggleSlowMotion: Pressed(keys, Keys.T),
            Quit: Pressed(keys, Keys.Escape));

        _previousKeys = keys;
        _previousPad = pad;
        return (input, commands);
    }

    private static bool IsDown(KeyboardState keys, Keys first, Keys second) => keys.IsKeyDown(first) || keys.IsKeyDown(second);

    private bool Pressed(KeyboardState keys, Keys key) => keys.IsKeyDown(key) && !_previousKeys.IsKeyDown(key);

    private bool Pressed(GamePadState pad, Buttons button) => pad.IsButtonDown(button) && !_previousPad.IsButtonDown(button);
}
