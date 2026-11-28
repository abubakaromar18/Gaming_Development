using System.Globalization;
using SaveFiles.Cli;
using SaveFiles.Core;
using SaveFiles.Core.Format;
using SaveFiles.Core.Game;
using SaveFiles.Core.Randomness;
using SaveFiles.Core.Schema;
using SaveFiles.Core.Storage;

const string Usage = """
    usage: savefiles <command> [options]

      play    --slot S [--dir D] [--seed N] [--seconds T] [--name P]
              simulate T seconds (default 120) and save; continues the slot if it exists
      load    --slot S [--dir D]          load a slot and report migrations / recovery
      inspect <file>                      show the header and decode a single file
      legacy  --slot S --version V [--dir D]
              write a sample save from retired schema V (1-3) as the slot's main file
      corrupt <file> [--offset N]         flip one byte (default: middle of the payload)
      demo    [--seed N]                  scripted tour in a fresh temp directory
    """;

CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;

try
{
    var cli = CliArgs.Parse(args);
    switch (cli.Command)
    {
        case "play":
            cli.Allow("slot", "dir", "seed", "seconds", "name");
            Play(Service(cli), cli.Require("slot"), (ulong)cli.GetInteger("seed", 1, 0, long.MaxValue),
                cli.GetInteger("seconds", 120, 0, 1_000_000), cli.Get("name", "Ada"));
            return 0;
        case "load":
            cli.Allow("slot", "dir");
            return Report(Service(cli).Load(cli.Require("slot"))) ? 0 : 1;
        case "inspect":
            cli.Allow();
            return Inspect(cli.Single("file")) ? 0 : 1;
        case "legacy":
            cli.Allow("slot", "dir", "version");
            WriteLegacy(Service(cli), cli.Require("slot"), (int)cli.GetInteger("version", 1, 1, ushort.MaxValue));
            return 0;
        case "corrupt":
            cli.Allow("offset");
            Corrupt(cli.Single("file"), cli.GetInteger("offset", -1, 0, SaveContainer.HeaderSize + SaveContainer.MaxPayloadBytes));
            return 0;
        case "demo":
            cli.Allow("seed");
            Demo((ulong)cli.GetInteger("seed", 7, 0, long.MaxValue));
            return 0;
        case "help" or "--help" or "-h":
            Console.WriteLine(Usage);
            return 0;
        default:
            throw new UsageException($"Unknown command '{cli.Command}'.");
    }
}
catch (UsageException ex)
{
    Console.Error.WriteLine($"error: {ex.Message}\n\n{Usage}");
    return 2;
}
catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or SaveFileException)
{
    Console.Error.WriteLine($"error: {ex.Message}");
    return 1;
}

static SaveService Service(CliArgs cli) => SaveService.ForDirectory(cli.Get("dir", "saves"));

static void Play(SaveService service, string slot, ulong seed, long seconds, string name)
{
    const double Dt = 1.0 / 60.0;
    var rng = new Pcg32(seed);
    var existing = service.Load(slot);
    var session = existing.Save is { } save ? GameSession.FromSave(save.Game, rng) : new GameSession(name, rng);
    Console.WriteLine(existing.Succeeded
        ? $"Continuing '{slot}' from {Path.GetFileName(existing.LoadedFrom)} ({FormatTime(session.PlaytimeSeconds)} played)."
        : $"New game in '{slot}' for {name}.");

    for (long frame = 0; frame < seconds * 60; frame++)
    {
        session.Update(Dt);
    }
    service.Save(slot, session.Snapshot());
    Console.WriteLine($"Played {seconds}s, {session.Encounters} encounters. Saved to {service.PathsFor(slot).Main}.");
    PrintGame(session.Snapshot());
}

static bool Report(LoadResult result)
{
    Console.WriteLine($"Status: {result.Status}");
    foreach (var problem in result.Problems)
    {
        Console.WriteLine($"  rejected {Path.GetFileName(problem.Path)}: {problem.Problem}: {problem.Detail}");
    }
    if (result.Save is not { } save)
    {
        return result.Status == LoadStatus.NotFound;
    }
    Console.WriteLine($"  loaded {Path.GetFileName(result.LoadedFrom)} (schema v{save.SourceVersion})");
    foreach (var step in save.AppliedMigrations)
    {
        Console.WriteLine($"  migrated {step}");
    }
    PrintGame(save.Game);
    return true;
}

static bool Inspect(string file)
{
    var bytes = File.ReadAllBytes(file);
    Console.WriteLine($"{file}: {bytes.Length} bytes");
    try
    {
        var header = SaveContainer.ReadHeader(bytes);
        Console.WriteLine($"  schema v{header.SchemaVersion}, payload {header.PayloadLength} bytes, CRC-32 0x{header.Checksum:X8}");
        var decoded = new SaveCodec(SaveSchema.CreatePipeline()).Decode(bytes);
        Console.WriteLine(decoded.WasMigrated ? $"  valid; would migrate: {string.Join("; ", decoded.AppliedMigrations)}" : "  valid, current version");
        return true;
    }
    catch (SaveFileException ex)
    {
        Console.WriteLine($"  {ex.Problem}: {ex.Message}");
        return false;
    }
}

static void WriteLegacy(SaveService service, string slot, int version)
{
    var paths = service.PathsFor(slot);
    Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(paths.Main))!);
    File.WriteAllBytes(paths.Main, LegacySamples.Encode(version));
    Console.WriteLine($"Wrote a schema v{version} save to {paths.Main}.");
}

static void Corrupt(string file, long offset)
{
    var bytes = File.ReadAllBytes(file);
    var at = offset >= 0 ? offset : SaveContainer.HeaderSize + (bytes.Length - SaveContainer.HeaderSize) / 2;
    if (at >= bytes.Length)
    {
        throw new UsageException($"Offset {at} is past the end of the {bytes.Length}-byte file.");
    }
    bytes[at] ^= 0x20;
    File.WriteAllBytes(file, bytes);
    Console.WriteLine($"Flipped bit 5 of byte {at} in {file}.");
}

static void Demo(ulong seed)
{
    var dir = Directory.CreateTempSubdirectory("savefiles-demo-").FullName;
    var service = SaveService.ForDirectory(dir);
    var paths = service.PathsFor("hero");
    Console.WriteLine($"Demo directory: {dir}\n");

    Step("1. Play two minutes and save. Then play one more and save again (the first save becomes .bak).");
    Play(service, "hero", seed, 120, "Ada");
    Play(service, "hero", seed + 1, 60, "Ada");

    Step("2. Damage one byte of hero.sav. The checksum catches it and the loader falls back to the backup.");
    Corrupt(paths.Main, -1);
    Report(service.Load("hero"));

    Step("3. A crash mid-save leaves a half-written .tmp, which is never trusted. The next save replaces it,\n" +
         "   and because hero.sav is damaged it is discarded instead of being rotated over the good backup.");
    File.WriteAllBytes(paths.Temp, File.ReadAllBytes(paths.Backup)[..20]);
    Play(service, "hero", seed + 2, 30, "Ada");

    Step("4. A save from schema v1 (an old build) is migrated v1 → v2 → v3 → v4 on load.");
    WriteLegacy(service, "old", 1);
    Report(service.Load("old"));

    Step("5. A save from a newer build (schema v9) is refused, not guessed at.");
    File.WriteAllBytes(service.PathsFor("future").Main, SaveContainer.Encode(9, LegacySamples.Payload(3)));
    Report(service.Load("future"));
}

static void Step(string text) => Console.WriteLine($"\n== {text}");

static void PrintGame(SaveGame game)
{
    var p = game.Profile;
    Console.WriteLine($"  {p.Name}  lv {p.Level}  xp {p.Xp}  gold {game.Wallet.Gold}  gems {game.Wallet.Gems}  " +
                      $"at ({game.Position.X:F1}, {game.Position.Y:F1})  played {FormatTime(game.PlaytimeSeconds)}");
    if (game.Inventory.Count > 0)
    {
        Console.WriteLine($"  items: {string.Join(", ", game.Inventory.Select(s => $"{s.Id} x{s.Count}"))}");
    }
    if (game.Quests.Count > 0)
    {
        Console.WriteLine($"  quests: {string.Join(", ", game.Quests.Select(q => $"{q.Key} stage {q.Value}"))}");
    }
}

static string FormatTime(double seconds) => TimeSpan.FromSeconds(Math.Round(seconds)).ToString(@"h\:mm\:ss");
