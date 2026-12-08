#include "core/Builtins.hpp"

#include "core/Console.hpp"

#include <format>
#include <stdexcept>
#include <string>

namespace dbg {

namespace {

std::string flagSummary(const CVar& var) {
    std::string out;
    if (var.hasFlag(CVarFlag::ReadOnly)) out += 'R';
    if (var.hasFlag(CVarFlag::Cheat)) out += 'C';
    if (var.hasFlag(CVarFlag::Archive)) out += 'A';
    return out.empty() ? "-" : out;
}

std::string joinArgs(std::span<const std::string> args, std::size_t from) {
    std::string out;
    for (std::size_t i = from; i < args.size(); ++i) {
        if (i > from) out += ' ';
        out += args[i];
    }
    return out;
}

void report(Console& c, const SetResult& result) {
    c.log(result.accepted() ? Severity::Info : Severity::Error, result.message);
}

} // namespace

void registerBuiltins(Console& console) {
    CVarRegistry& cvars = console.cvars();

    cvars.add({.name = "sv_cheats",
               .description = "allow changing cheat-protected cvars (resets them when turned off)",
               .defaultValue = false});
    cvars.onChange("sv_cheats", [&cvars](const CVar& v) { cvars.setCheatsEnabled(v.asBool()); });

    console.registerCommand({
        .name = "help",
        .usage = "help [command|cvar]",
        .description = "list commands, or describe one command or cvar",
        .minArgs = 0,
        .maxArgs = 1,
        .handler =
            [](Console& c, std::span<const std::string> args) {
                if (args.size() == 1) {
                    c.print("Type a command or cvar name. TAB completes, UP/DOWN browse history.");
                    c.print("Useful: cmdlist, cvarlist, help <name>, alias, set sv_cheats 1");
                    return;
                }
                if (const CommandSpec* cmd = c.findCommand(args[1])) {
                    c.print(std::format("{} - {}", cmd->usage, cmd->description));
                } else if (const CVar* var = c.cvars().find(args[1])) {
                    std::string range;
                    if (var->min() || var->max()) {
                        range = std::format(" range [{}, {}]",
                                            var->min() ? std::format("{}", *var->min()) : "-inf",
                                            var->max() ? std::format("{}", *var->max()) : "inf");
                    }
                    c.print(std::format("{} ({}, flags {}{}) = \"{}\" - {}", var->name(),
                                        typeName(var->type()), flagSummary(*var), range,
                                        var->toString(), var->description()));
                } else {
                    c.error(std::format("no command or cvar named '{}'", args[1]));
                }
            },
    });

    console.registerCommand({
        .name = "cmdlist",
        .usage = "cmdlist [prefix]",
        .description = "list commands, optionally filtered by prefix",
        .minArgs = 0,
        .maxArgs = 1,
        .handler =
            [](Console& c, std::span<const std::string> args) {
                const auto names = c.commandNames(args.size() > 1 ? args[1] : std::string{});
                for (const auto& name : names) {
                    c.print(std::format("  {:<14} {}", name, c.findCommand(name)->description));
                }
                c.print(std::format("{} command(s)", names.size()));
            },
    });

    console.registerCommand({
        .name = "cvarlist",
        .usage = "cvarlist [prefix]",
        .description = "list cvars with flags (R=read-only C=cheat A=archived, *=modified)",
        .minArgs = 0,
        .maxArgs = 1,
        .handler =
            [](Console& c, std::span<const std::string> args) {
                const auto names = c.cvars().namesWithPrefix(args.size() > 1 ? args[1] : std::string{});
                for (const auto& name : names) {
                    const CVar& v = *c.cvars().find(name);
                    c.print(std::format(" {}{:<3} {:<20} = {}", v.isModified() ? '*' : ' ',
                                        flagSummary(v), name, v.toString()));
                }
                c.print(std::format("{} cvar(s)", names.size()));
            },
    });

    console.registerCommand({
        .name = "set",
        .usage = "set <cvar> <value>",
        .description = "set a cvar (same as typing `<cvar> <value>`)",
        .minArgs = 2,
        .maxArgs = 2,
        .handler = [](Console& c, std::span<const std::string> args) {
            report(c, c.cvars().set(args[1], args[2]));
        },
    });

    console.registerCommand({
        .name = "get",
        .usage = "get <cvar>",
        .description = "print a cvar's value",
        .minArgs = 1,
        .maxArgs = 1,
        .handler =
            [](Console& c, std::span<const std::string> args) {
                if (const CVar* v = c.cvars().find(args[1])) {
                    c.print(std::format("{} = {}", v->name(), v->toString()));
                } else {
                    c.error(std::format("unknown cvar '{}'", args[1]));
                }
            },
    });

    console.registerCommand({
        .name = "reset",
        .usage = "reset <cvar|*>",
        .description = "restore a cvar (or all with *) to its default",
        .minArgs = 1,
        .maxArgs = 1,
        .handler =
            [](Console& c, std::span<const std::string> args) {
                if (args[1] == "*") {
                    c.cvars().resetAll();
                    c.print("all cvars reset to defaults");
                } else {
                    report(c, c.cvars().reset(args[1]));
                }
            },
    });

    console.registerCommand({
        .name = "toggle",
        .usage = "toggle <bool cvar>",
        .description = "flip a boolean cvar",
        .minArgs = 1,
        .maxArgs = 1,
        .handler =
            [](Console& c, std::span<const std::string> args) {
                const CVar* v = c.cvars().find(args[1]);
                if (v == nullptr) {
                    c.error(std::format("unknown cvar '{}'", args[1]));
                } else if (v->type() != CVarType::Bool) {
                    c.error(std::format("{} is a {}, not a bool", v->name(), typeName(v->type())));
                } else {
                    report(c, c.cvars().set(args[1], v->asBool() ? "0" : "1"));
                }
            },
    });

    console.registerCommand({
        .name = "echo",
        .usage = "echo <text...>",
        .description = "print text to the console",
        .minArgs = 0,
        .maxArgs = kUnlimitedArgs,
        .handler = [](Console& c, std::span<const std::string> args) { c.print(joinArgs(args, 1)); },
    });

    console.registerCommand({
        .name = "clear",
        .usage = "clear",
        .description = "clear the console log",
        .handler = [](Console& c, std::span<const std::string>) { c.clearLog(); },
    });

    console.registerCommand({
        .name = "alias",
        .usage = "alias [name [\"commands\"]]",
        .description = "list aliases, show one, or define one (quote bodies with ';')",
        .minArgs = 0,
        .maxArgs = 2,
        .handler =
            [](Console& c, std::span<const std::string> args) {
                if (args.size() == 1) {
                    for (const auto& [name, body] : c.aliases()) {
                        c.print(std::format("  {} = \"{}\"", name, body));
                    }
                    c.print(std::format("{} alias(es)", c.aliases().size()));
                } else if (args.size() == 2) {
                    const auto it = c.aliases().find(toLower(args[1]));
                    if (it == c.aliases().end()) {
                        c.error(std::format("no alias named '{}'", args[1]));
                    } else {
                        c.print(std::format("{} = \"{}\"", it->first, it->second));
                    }
                } else {
                    try {
                        c.setAlias(args[1], args[2]);
                    } catch (const std::invalid_argument& e) {
                        c.error(e.what());
                    }
                }
            },
    });

    console.registerCommand({
        .name = "unalias",
        .usage = "unalias <name>",
        .description = "remove an alias",
        .minArgs = 1,
        .maxArgs = 1,
        .handler =
            [](Console& c, std::span<const std::string> args) {
                if (!c.removeAlias(args[1])) {
                    c.error(std::format("no alias named '{}'", args[1]));
                }
            },
    });
}

} // namespace dbg
