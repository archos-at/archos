#pragma once

#include <map>
#include <string>

namespace workspace_panel {

struct JsonValue {
    enum class Kind { Null, Bool, Text, Other };
    Kind kind = Kind::Null;
    bool truth = false;
    std::string text;
};

using JsonObject = std::map<std::string, JsonValue>;

bool parseJsonObject (const std::string& source, JsonObject& object);
std::string quoteJson (const std::string& text);
bool isValidUtf8 (const std::string& text);

}
