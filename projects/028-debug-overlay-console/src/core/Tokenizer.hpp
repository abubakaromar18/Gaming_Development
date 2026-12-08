#pragma once

#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace dbg {

// One command invocation: argv[0] is the command name.
using Statement = std::vector<std::string>;

struct TokenizeResult {
    std::vector<Statement> statements;
    std::optional<std::string> error; // set when the line is malformed
};

// Quake-style command-line grammar:
//   line      := statement (';' statement)*
//   statement := token*
//   token     := bare-word | '"' quoted-text '"'
// Inside quotes, `\"` and `\\` are escapes and `;` / `//` are literal.
// Outside quotes, `//` starts a comment that runs to the end of the line.
// Empty statements (e.g. "a;;b" or a trailing ';') are dropped.
TokenizeResult tokenize(std::string_view line);

// Wraps a token in quotes (escaping as needed) when it would not survive a
// round trip through tokenize() as a single bare word.
std::string quoteIfNeeded(std::string_view token);

} // namespace dbg
