#include "core/Tokenizer.hpp"

#include <cctype>

namespace dbg {

namespace {

bool isSpace(char c) { return std::isspace(static_cast<unsigned char>(c)) != 0; }

} // namespace

TokenizeResult tokenize(std::string_view line) {
    TokenizeResult result;
    Statement current;
    std::string token;
    bool inToken = false; // distinguishes `""` (an empty token) from no token

    auto endToken = [&] {
        if (inToken) {
            current.push_back(std::move(token));
            token.clear();
            inToken = false;
        }
    };
    auto endStatement = [&] {
        endToken();
        if (!current.empty()) {
            result.statements.push_back(std::move(current));
            current.clear();
        }
    };

    for (std::size_t i = 0; i < line.size(); ++i) {
        const char c = line[i];

        if (c == '"') {
            // A quote starts a new token or continues a bare one (a"b c" -> `ab c`).
            inToken = true;
            bool closed = false;
            for (++i; i < line.size(); ++i) {
                const char q = line[i];
                if (q == '\\' && i + 1 < line.size() && (line[i + 1] == '"' || line[i + 1] == '\\')) {
                    token.push_back(line[++i]);
                } else if (q == '"') {
                    closed = true;
                    break;
                } else {
                    token.push_back(q);
                }
            }
            if (!closed) {
                result.statements.clear();
                result.error = "unterminated quote";
                return result;
            }
        } else if (c == '/' && i + 1 < line.size() && line[i + 1] == '/') {
            break; // comment
        } else if (c == ';') {
            endStatement();
        } else if (isSpace(c)) {
            endToken();
        } else {
            inToken = true;
            token.push_back(c);
        }
    }
    endStatement();
    return result;
}

std::string quoteIfNeeded(std::string_view token) {
    bool needsQuotes = token.empty();
    for (std::size_t i = 0; i < token.size() && !needsQuotes; ++i) {
        const char c = token[i];
        needsQuotes = isSpace(c) || c == '"' || c == ';' ||
                      (c == '/' && i + 1 < token.size() && token[i + 1] == '/');
    }
    if (!needsQuotes) {
        return std::string(token);
    }
    std::string out = "\"";
    for (char c : token) {
        if (c == '"' || c == '\\') {
            out.push_back('\\');
        }
        out.push_back(c);
    }
    out.push_back('"');
    return out;
}

} // namespace dbg
