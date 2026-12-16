using CharacterAnimator.Core.Character;
using CharacterAnimator.Core.Rendering;
using CharacterAnimator.Core.Simulation;
using Microsoft.Xna.Framework;
using Microsoft.Xna.Framework.Graphics;
using Microsoft.Xna.Framework.Input;

namespace CharacterAnimator.Desktop;

/// <summary>
/// The MonoGame host: owns the window and GPU resources, and passes frame time and input to the
/// core session. The scene is drawn with a uniform scale that fits it to the window.
/// </summary>
public sealed class AnimatorGame : Game
{
    private readonly DemoSession _session;
    private readonly DeviceInput _input = new();
    private SpriteBatch? _batch;
    private Texture2D? _pixel;
    private SpriteBatchCanvas? _canvas;

    public AnimatorGame(int seed)
    {
        _session = new DemoSession(seed);

        // The manager registers itself with the Game and is picked up during initialization.
        _ = new GraphicsDeviceManager(this)
        {
            PreferredBackBufferWidth = SceneRenderer.Width * 4 / 3,
            PreferredBackBufferHeight = SceneRenderer.Height * 4 / 3,
            PreferMultiSampling = true, // Smooths the edges of rotated limbs.
        };

        // The session has its own fixed step, so ask MonoGame for the real frame time.
        IsFixedTimeStep = false;
        IsMouseVisible = true;
        Window.AllowUserResizing = true;
        Window.Title = "Animation State Machine";
    }

    protected override void LoadContent()
    {
        _batch = new SpriteBatch(GraphicsDevice);
        _pixel = new Texture2D(GraphicsDevice, 1, 1);
        _pixel.SetData(new[] { Color.White });
        _canvas = new SpriteBatchCanvas(_batch, _pixel);
    }

    protected override void Update(GameTime gameTime)
    {
        // An unfocused window feeds neutral input, so no key sticks while you are in another app.
        var (input, commands) = IsActive
            ? _input.Poll(Keyboard.GetState(), GamePad.GetState(PlayerIndex.One))
            : (default(FighterInput), default(HostCommands));

        if (commands.Quit)
        {
            Exit();
        }
        if (commands.ToggleBlending)
        {
            _session.Fighter.Animator.BlendingEnabled = !_session.Fighter.Animator.BlendingEnabled;
        }
        if (commands.ToggleSlowMotion)
        {
            _session.SlowMotion = !_session.SlowMotion;
        }
        _session.Update((float)gameTime.ElapsedGameTime.TotalSeconds, input);
        base.Update(gameTime);
    }

    protected override void Draw(GameTime gameTime)
    {
        var viewport = GraphicsDevice.Viewport;
        var scale = MathF.Min(viewport.Width / (float)SceneRenderer.Width, viewport.Height / (float)SceneRenderer.Height);
        var fit = Matrix.CreateScale(scale, scale, 1f) * Matrix.CreateTranslation(
            (viewport.Width - SceneRenderer.Width * scale) / 2f, (viewport.Height - SceneRenderer.Height * scale) / 2f, 0f);

        GraphicsDevice.Clear(Color.Black);
        _batch!.Begin(blendState: BlendState.NonPremultiplied, transformMatrix: fit);
        SceneRenderer.Draw(_canvas!, _session);
        _batch.End();
        base.Draw(gameTime);
    }

    protected override void UnloadContent()
    {
        _pixel?.Dispose();
        _batch?.Dispose();
        base.UnloadContent();
    }
}
