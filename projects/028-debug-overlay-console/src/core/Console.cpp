#include "core/Console.hpp"

#include <algorithm>
#include <format>
#include <stdexcept>

namespace dbg {

Console::Console(CVarRegistry& cvars, std::size_t logCapacity)
    : cvars_(cvars), logCapacity_(logCapacity) {
    if (logCapacity_ == 0) {
        throw std::invalid_argument("console log capacity must be > 0");
    }
}

void Console::registerCommand(CommandSpec spec) {
    spec.name = toLower(spec.name);
    if (spec.name.empty()) {
        throw std::invalid_argument("command name must not be empty");
    }
    if (!spec.handler) {
        throw std::invalid_argument(std::format("command '{}' has no handler", spec.name));
    }
    if (spec.minArgs > spec.maxArgs) {
        throw std::invalid_argument(std::format("command '{}': minArgs > maxArgs", spec.name));
    }
    if (commands_.contains(spec.name) || cvars_.contains(spec.name)) {
        throw std::invalid_argument(std::format("name '{}' is already taken", spec.name));
    }
    if (spec.usage.empty()) {
        spec.usage = spec.name;
    }
    std::string key = spec.name;
    commands_.emplace(std::move(key), std::move(spec));
}

bool Console::hasCommand(std::string_view name) const { return findCommand(name) != nullptr; }

const CommandSpec* Console::findCommand(std::string_view name) const {
    const auto it = commands_.find(toLower(name));
    return it == commands_.end() ? nullptr : &it->second;
}

std::vector<std::string> Console::commandNames(std::string_view prefix) const {
    const std::string p = toLower(prefix);
    std::vector<std::string> out;
    for (auto it = commands_.lower_bound(p); it != commands_.end() && it->first.starts_with(p); ++it) {
        out.push_back(it->first);
    }
    return out;
}

void Console::submit(std::string_view line) {
    log(Severity::Echo, std::format("> {}", line));
    execute(line);
}

void Console::execute(std::string_view line) { runLine(line, 0); }

void Console::executeScript(std::string_view script) {
    std::size_t start = 0;
    while (start <= script.size()) {
        const std::size_t end = script.find('\n', start);
        std::string_view line = script.substr(start, end == std::string_view::npos ? end : end - start);
        if (!line.empty() && line.back() == '\r') {
            line.remove_suffix(1);
        }
        runLine(line, 0);
        if (end == std::string_view::npos) {
            break;
        }
        start = end + 1;
    }
}

void Console::runLine(std::string_view line, int depth) {
    const TokenizeResult parsed = tokenize(line);
    if (parsed.error) {
        error(std::format("parse error: {}", *parsed.error));
        return;
    }
    for (const Statement& argv : parsed.statements) {
        runStatement(argv, depth);
    }
}

void Console::runStatement(const Statement& argv, int depth) {
    const std::string name = toLower(argv.front());
    const std::span<const std::string> args(argv);

    if (const auto alias = aliases_.find(name); alias != aliases_.end()) {
        if (depth >= kMaxAliasDepth) {
            error(std::format("alias '{}': expansion deeper than {} (recursive alias?)", name,
                              kMaxAliasDepth));
            return;
        }
        // Copy: the alias body may redefine or remove this alias while running.
        const std::string body = alias->second;
        runLine(body, depth + 1);
        return;
    }

    if (const auto cmd = commands_.find(name); cmd != commands_.end()) {
        const CommandSpec& spec = cmd->second;
        const std::size_t given = args.size() - 1;
        if (given < spec.minArgs || given > spec.maxArgs) {
            error(std::format("usage: {}", spec.usage));
            return;
        }
        // Copy the handler: it may register or replace commands while running.
        const CommandHandler handler = spec.handler;
        handler(*this, args);
        return;
    }

    if (const CVar* var = cvars_.find(name)) {
        if (args.size() == 1) {
            print(std::format("{} = \"{}\" (default \"{}\") - {}", var->name(), var->toString(),
                              var->defaultToString(), var->description()));
        } else if (args.size() == 2) {
            const SetResult result = cvars_.set(name, args[1]);
            log(result.accepted() ? Severity::Info : Severity::Error, result.message);
        } else {
            error(std::format("usage: {} <value>  (quote values that contain spaces)", name));
        }
        return;
    }

    error(std::format("unknown command '{}'", argv.front()));
}

void Console::setAlias(std::string_view name, std::string body) {
    std::string key = toLower(name);
    if (commands_.contains(key) || cvars_.contains(key)) {
        throw std::invalid_argument(std::format("alias '{}' would shadow a command or cvar", key));
    }
    aliases_[std::move(key)] = std::move(body);
}

bool Console::removeAlias(std::string_view name) {
    const auto it = aliases_.find(toLower(name));
    if (it == aliases_.end()) {
        return false;
    }
    aliases_.erase(it);
    return true;
}

void Console::log(Severity severity, std::string text) {
    lines_.push_back({severity, std::move(text)});
    while (lines_.size() > logCapacity_) {
        lines_.pop_front();
    }
}

std::vector<std::string> Console::completionCandidates(std::string_view prefix) const {
    const std::string p = toLower(prefix);
    std::vector<std::string> out = commandNames(p);
    const std::vector<std::string> vars = cvars_.namesWithPrefix(p);
    out.insert(out.end(), vars.begin(), vars.end());
    for (auto it = aliases_.lower_bound(p); it != aliases_.end() && it->first.starts_with(p); ++it) {
        out.push_back(it->first);
    }
    std::sort(out.begin(), out.end());
    out.erase(std::unique(out.begin(), out.end()), out.end());
    return out;
}

} // namespace dbg
