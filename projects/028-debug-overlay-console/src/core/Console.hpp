#pragma once

#include "core/CVar.hpp"
#include "core/Tokenizer.hpp"

#include <cstddef>
#include <deque>
#include <functional>
#include <map>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace dbg {

enum class Severity { Echo, Info, Warning, Error };

struct LogLine {
    Severity severity;
    std::string text;
};

class Console;

// argv[0] is the command name; handlers validate the rest themselves beyond
// the min/max argument counts the console checks for them.
using CommandHandler = std::function<void(Console&, std::span<const std::string> args)>;

struct CommandSpec {
    std::string name;
    std::string usage;       // e.g. "spawn <count>"
    std::string description;
    std::size_t minArgs = 0; // not counting the command name
    std::size_t maxArgs = 0;
    CommandHandler handler;
};

inline constexpr std::size_t kUnlimitedArgs = static_cast<std::size_t>(-1);

// The developer console: a command interpreter over a CVarRegistry, with a
// bounded scroll-back log. It knows nothing about fonts, keys, or windows;
// the platform layer feeds it lines and draws its log.
//
// Resolution order for `name args...`:
//   1. alias    -> the alias body is executed (recursion-limited)
//   2. command  -> the handler runs
//   3. cvar     -> no args prints it, one arg sets it
class Console {
public:
    explicit Console(CVarRegistry& cvars, std::size_t logCapacity = 512);

    CVarRegistry& cvars() { return cvars_; }
    const CVarRegistry& cvars() const { return cvars_; }

    // Throws std::invalid_argument on a duplicate name, a clash with a cvar,
    // or a missing handler.
    void registerCommand(CommandSpec spec);
    bool hasCommand(std::string_view name) const;
    const CommandSpec* findCommand(std::string_view name) const;
    std::vector<std::string> commandNames(std::string_view prefix = {}) const;

    // Interactive entry point: echoes the line, then runs it.
    void submit(std::string_view line);
    // Runs a line without echoing it (bindings, config files, aliases).
    void execute(std::string_view line);
    // Runs a multi-line script, e.g. an autoexec/config file.
    void executeScript(std::string_view script);

    // Aliases are user-defined macros: `alias reload "clear; reseed 1"`.
    void setAlias(std::string_view name, std::string body);
    bool removeAlias(std::string_view name);
    const std::map<std::string, std::string, std::less<>>& aliases() const { return aliases_; }

    void print(std::string text) { log(Severity::Info, std::move(text)); }
    void warn(std::string text) { log(Severity::Warning, std::move(text)); }
    void error(std::string text) { log(Severity::Error, std::move(text)); }
    void log(Severity severity, std::string text);

    const std::deque<LogLine>& lines() const { return lines_; }
    void clearLog() { lines_.clear(); }
    std::size_t logCapacity() const { return logCapacity_; }

    // Everything that could be typed as argv[0] and starts with `prefix`:
    // commands, cvars, and aliases, sorted and de-duplicated.
    std::vector<std::string> completionCandidates(std::string_view prefix) const;

    // Alias expansion depth limit; `alias a a` must not hang the game.
    static constexpr int kMaxAliasDepth = 16;

private:
    void runStatement(const Statement& argv, int depth);
    void runLine(std::string_view line, int depth);

    CVarRegistry& cvars_;
    std::size_t logCapacity_;
    std::deque<LogLine> lines_;
    std::map<std::string, CommandSpec, std::less<>> commands_;
    std::map<std::string, std::string, std::less<>> aliases_;
};

} // namespace dbg
