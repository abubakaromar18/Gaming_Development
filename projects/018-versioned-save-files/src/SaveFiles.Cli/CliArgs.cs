using System.Globalization;

namespace SaveFiles.Cli;

/// <summary>Thrown for bad command-line input; the message is shown with the usage text.</summary>
internal sealed class UsageException(string message) : Exception(message);

/// <summary>A command name, positional arguments and <c>--key value</c> options.</summary>
internal sealed class CliArgs
{
    private readonly Dictionary<string, string> _options;

    private CliArgs(string command, IReadOnlyList<string> positional, Dictionary<string, string> options)
    {
        Command = command;
        Positional = positional;
        _options = options;
    }

    public string Command { get; }

    public IReadOnlyList<string> Positional { get; }

    public static CliArgs Parse(IReadOnlyList<string> args)
    {
        if (args.Count == 0)
        {
            throw new UsageException("No command given.");
        }
        var positional = new List<string>();
        var options = new Dictionary<string, string>(StringComparer.Ordinal);
        for (var i = 1; i < args.Count; i++)
        {
            if (args[i].StartsWith("--", StringComparison.Ordinal))
            {
                if (i + 1 >= args.Count)
                {
                    throw new UsageException($"Option {args[i]} needs a value.");
                }
                options[args[i][2..]] = args[++i];
            }
            else
            {
                positional.Add(args[i]);
            }
        }
        return new CliArgs(args[0], positional, options);
    }

    /// <summary>Rejects options the command doesn't know, so typos don't silently fall back to defaults.</summary>
    public void Allow(params string[] names)
    {
        var unknown = _options.Keys.Except(names).FirstOrDefault();
        if (unknown is not null)
        {
            throw new UsageException($"Unknown option --{unknown} for '{Command}'.");
        }
    }

    public string Get(string name, string fallback) => _options.GetValueOrDefault(name, fallback);

    public string Require(string name) =>
        _options.TryGetValue(name, out var value) ? value : throw new UsageException($"'{Command}' needs --{name}.");

    public long GetInteger(string name, long fallback, long min, long max)
    {
        if (!_options.TryGetValue(name, out var text))
        {
            return fallback;
        }
        if (!long.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out var value) || value < min || value > max)
        {
            throw new UsageException($"--{name} must be an integer in [{min}, {max}], got \"{text}\".");
        }
        return value;
    }

    public string Single(string what) => Positional.Count == 1
        ? Positional[0]
        : throw new UsageException($"'{Command}' needs exactly one {what}.");
}
