#include "connector_versions.hpp"

#include "json_object.hpp"

#include <rapidjson/document.h>

#include <algorithm>
#include <cstdlib>

namespace workspace_panel {

namespace {

const std::size_t MostParts = 4;
const std::size_t MostDigits = 9;

std::vector<long> partsOf (const std::string& version)
{
    std::vector<long> parts;
    std::string part;
    for (const char letter : version + ".") {
        if (letter != '.') {
            part += letter;
            continue;
        }
        parts.push_back (std::strtol (part.c_str (), nullptr, 10));
        part.clear ();
    }
    return parts;
}

bool isNumber (const std::string& part)
{
    if (part.empty () || part.size () > MostDigits) {
        return false;
    }
    for (const char letter : part) {
        if (letter < '0' || letter > '9') {
            return false;
        }
    }
    return true;
}

}

bool isDottedVersion (const std::string& version)
{
    std::size_t parts = 0;
    std::string part;
    for (const char letter : version + ".") {
        if (letter != '.') {
            part += letter;
            continue;
        }
        if (!isNumber (part) || ++parts > MostParts) {
            return false;
        }
        part.clear ();
    }
    return parts >= 2;
}

bool isLaterVersion (const std::string& version, const std::string& than)
{
    const std::vector<long> first = partsOf (version);
    const std::vector<long> second = partsOf (than);
    for (std::size_t index = 0; index < std::max (first.size (), second.size ()); ++index) {
        const long one = index < first.size () ? first[index] : 0;
        const long other = index < second.size () ? second[index] : 0;
        if (one != other) {
            return one > other;
        }
    }
    return false;
}

std::string versionOfBuild (const std::string& release, const std::string& buildNumber)
{
    std::string digits;
    for (const char letter : buildNumber) {
        if (letter >= '0' && letter <= '9') {
            digits += letter;
        } else if (letter != '\n' && letter != '\r' && letter != ' ') {
            digits.clear ();
            break;
        }
    }
    return release + "." + (isNumber (digits) ? std::to_string (std::strtol (digits.c_str (), nullptr, 10)) : "0");
}

bool isVerifiedFor (const std::string& verified, const std::string& version, int pipe)
{
    rapidjson::Document document;
    if (document.Parse (verified.c_str (), verified.size ()).HasParseError () || !document.IsObject ()) {
        return false;
    }
    const auto said = document.FindMember ("version");
    const auto speaks = document.FindMember ("addonPipe");
    return said != document.MemberEnd () && said->value.IsString () && version == said->value.GetString () &&
        speaks != document.MemberEnd () && speaks->value.IsInt () && speaks->value.GetInt () == pipe;
}

std::string newestHealthy (const std::vector<StagedFolder>& staged, const std::string& installedVersion, int pipe)
{
    std::string newest;
    for (const StagedFolder& folder : staged) {
        const bool qualifies = isDottedVersion (folder.name) && !folder.bad && isVerifiedFor (folder.verified, folder.name, pipe) &&
            isLaterVersion (folder.name, installedVersion);
        if (qualifies && (newest.empty () || isLaterVersion (folder.name, newest))) {
            newest = folder.name;
        }
    }
    return newest;
}

std::string badMark (const std::string& reason, const std::string& markedAt)
{
    return "{\"reason\":" + quoteJson (reason) + ",\"markedAt\":" + quoteJson (markedAt) + "}";
}

std::vector<std::string> connectorArguments (const std::string& workspace, int pipe)
{
    return { "run", "--parent", "addon", "--workspace", workspace, "--pipe", std::to_string (pipe) };
}

}
