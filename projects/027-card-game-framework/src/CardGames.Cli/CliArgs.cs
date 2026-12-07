namespace CardGames.Cli;

/// <summary>Thrown for bad command-line input; Program turns it into a usage message and exit code 2.</summary>
internal sealed class UsageException : Exception
{
    public UsageException(string message) : base(message) { }
}

/// <summary>"command --name value --flag" parsing with typed, validated accessors.</summary>
internal sealed class CliArgs
{
    private readonly Dictionary<string, string?> _options = new(StringComparer.OrdinalIgnoreCase);

    private CliArgs(string command) => Command = command;

    public string Command { get; }

    public static CliArgs Parse(string[] args)
    {
        var parsed = new CliArgs(args.Length == 0 ? "play" : args[0].ToLowerInvariant());
        for (var i = 1; i < args.Length; i++)
        {
            var arg = args[i];
            if (!arg.StartsWith("--", StringComparison.Ordinal) || arg.Length == 2)
            {
                throw new UsageException($"Unexpected argument '{arg}'.");
            }
            var hasValue = i + 1 < args.Length && !args[i + 1].StartsWith("--", StringComparison.Ordinal);
            parsed._options[arg[2..]] = hasValue ? args[++i] : null;
        }
        return parsed;
    }

    public bool Flag(string name) => _options.ContainsKey(name);

    public int Int(string name, int fallback, int min, int max)
    {
        if (!_options.TryGetValue(name, out var text))
        {
            return fallback;
        }
        if (!int.TryParse(text, out var value) || value < min || value > max)
        {
            throw new UsageException($"--{name} needs a whole number from {min} to {max}.");
        }
        return value;
    }

    public ulong Seed(ulong fallback)
    {
        if (!_options.TryGetValue("seed", out var text))
        {
            return fallback;
        }
        return ulong.TryParse(text, out var seed) ? seed : throw new UsageException("--seed needs a non-negative whole number.");
    }

    /// <summary>Rejects options the command does not understand, so typos are not silently ignored.</summary>
    public void Allow(params string[] names)
    {
        var unknown = _options.Keys.FirstOrDefault(key => !names.Contains(key, StringComparer.OrdinalIgnoreCase));
        if (unknown is not null)
        {
            throw new UsageException($"'{Command}' does not take --{unknown}.");
        }
    }
}
