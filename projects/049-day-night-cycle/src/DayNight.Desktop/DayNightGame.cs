using System.Globalization;
using DayNight.Core.Rendering;
using DayNight.Core.Simulation;
using Microsoft.Xna.Framework;
using Microsoft.Xna.Framework.Input;

namespace DayNight.Desktop;

/// <summary>
/// The MonoGame host: owns the window, reads the keyboard, passes real frame time to the core
/// world, and hands the composer a SpriteBatch-backed canvas. No lighting logic lives here.
/// </summary>
public sealed class DayNightGame : Game
{
    private const double MinScale = 0.0125; // a 32-minute day
    private const double MaxScale = 12.8;   // a 2-second day
    private const double ScrubHoursPerSecond = 4.0;

    private readonly DayNightWorld _world;
    private SpriteBatchCanvas? _canvas;
    private SceneComposer? _composer;
    private KeyboardState _previous;

    public DayNightGame(ulong seed, double startHour)
    {
        _world = DayNightWorld.Create(seed, startHour, hoursPerRealSecond: 0.1);

        _ = new GraphicsDeviceManager(this)
        {
            PreferredBackBufferWidth = 1280,
            PreferredBackBufferHeight = 720,
        };
        IsFixedTimeStep = false;
        IsMouseVisible = true;
        Window.AllowUserResizing = true;
    }

    protected override void LoadContent()
    {
        _canvas = new SpriteBatchCanvas(GraphicsDevice);
        _composer = new SceneComposer(_canvas);
    }

    protected override void UnloadContent() => _canvas?.Dispose();

    protected override void Update(GameTime gameTime)
    {
        var dt = gameTime.ElapsedGameTime.TotalSeconds;
        var keys = IsActive ? Keyboard.GetState() : default;
        HandleInput(keys, dt);
        _previous = keys;

        _world.Update(dt);
        Window.Title = Title();
        base.Update(gameTime);
    }

    protected override void Draw(GameTime gameTime)
    {
        var viewport = GraphicsDevice.Viewport;
        GraphicsDevice.Clear(Color.Black);
        _canvas!.Begin();
        _composer!.Draw(_world, viewport.Width, viewport.Height);
        _canvas.End();
        base.Draw(gameTime);
    }

    private void HandleInput(KeyboardState keys, double dt)
    {
        var clock = _world.Clock;
        if (Pressed(keys, Keys.Escape))
        {
            Exit();
        }
        if (Pressed(keys, Keys.Space))
        {
            clock.Paused = !clock.Paused;
        }
        if (Pressed(keys, Keys.Up))
        {
            clock.HoursPerRealSecond = Math.Min(MaxScale, clock.HoursPerRealSecond * 2);
        }
        if (Pressed(keys, Keys.Down))
        {
            clock.HoursPerRealSecond = Math.Max(MinScale, clock.HoursPerRealSecond / 2);
        }
        if (Pressed(keys, Keys.G))
        {
            _composer!.GradingEnabled = !_composer.GradingEnabled;
        }
        if (Pressed(keys, Keys.H))
        {
            _composer!.TimelineVisible = !_composer.TimelineVisible;
        }

        // Number keys jump forward to key moments of the day, as a "wait until" menu would.
        var profile = _world.Profile;
        if (Pressed(keys, Keys.D1))
        {
            _world.SkipTo(profile.SunriseHour);
        }
        if (Pressed(keys, Keys.D2))
        {
            _world.SkipTo(profile.NoonHour);
        }
        if (Pressed(keys, Keys.D3))
        {
            _world.SkipTo(profile.SunsetHour);
        }
        if (Pressed(keys, Keys.D4))
        {
            _world.SkipTo(profile.MidnightHour);
        }

        // Holding left or right scrubs the clock, in either direction.
        var scrub = (keys.IsKeyDown(Keys.Right) ? 1 : 0) - (keys.IsKeyDown(Keys.Left) ? 1 : 0);
        if (scrub != 0)
        {
            _world.Scrub(clock.TimeOfDay + scrub * ScrubHoursPerSecond * dt);
        }
    }

    private bool Pressed(KeyboardState keys, Keys key) => keys.IsKeyDown(key) && !_previous.IsKeyDown(key);

    private string Title()
    {
        var clock = _world.Clock;
        var minutes = (int)(clock.TimeOfDay * 60);
        var dayLength = 24.0 / clock.HoursPerRealSecond;
        return string.Create(CultureInfo.InvariantCulture,
            $"Day/Night Cycle · day {clock.Day + 1} · {minutes / 60:00}:{minutes % 60:00} · {_world.Phase}" +
            $" · {(clock.Paused ? "paused" : $"day = {dayLength:0.#} s")} · lamps {_world.Lamps.LitCount}/{_world.Lamps.Count}" +
            $" · grade {(_composer!.GradingEnabled ? "on" : "off")}");
    }
}
