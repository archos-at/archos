#include "workspace_address.hpp"

#include "json_object.hpp"
#include "places.hpp"

#include <algorithm>

namespace workspace_panel {

namespace {

const std::size_t LongestPath = 2048;
const std::string Https = "https://";
const std::string Http = "http://";

bool isDigit (char c) { return c >= '0' && c <= '9'; }
bool isLetter (char c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'); }

std::string lowerCased (std::string text)
{
    std::transform (text.begin (), text.end (), text.begin (), [] (char c) {
        return c >= 'A' && c <= 'Z' ? static_cast<char> (c + 32) : c;
    });
    return text;
}

bool startsWith (const std::string& text, const std::string& start)
{
    return text.compare (0, start.size (), start) == 0;
}

bool isHostName (const std::string& host)
{
    if (host.empty () || host.size () > 253) {
        return false;
    }
    std::string label;
    for (const char c : host + ".") {
        if (c != '.') {
            label += c;
            continue;
        }
        if (label.empty () || label.size () > 63 || label.front () == '-' || label.back () == '-') {
            return false;
        }
        label.clear ();
    }
    return std::all_of (host.begin (), host.end (), [] (char c) { return isDigit (c) || isLetter (c) || c == '-' || c == '.'; });
}

bool isIpv6Literal (const std::string& host)
{
    return host.size () >= 4 && host.size () <= 47 && host.front () == '[' && host.back () == ']' &&
        std::count (host.begin (), host.end (), ':') >= 2 &&
        std::all_of (host.begin () + 1, host.end () - 1, [] (char c) { return isDigit (c) || (c >= 'a' && c <= 'f') || c == ':' || c == '.'; });
}

bool isPort (const std::string& port)
{
    return !port.empty () && port.size () <= 5 && std::all_of (port.begin (), port.end (), isDigit) &&
        std::stoi (port) > 0 && std::stoi (port) <= 65535;
}

int hexValue (char c)
{
    const std::size_t value = std::string ("0123456789abcdef").find (lowerCased (std::string (1, c)));
    return value == std::string::npos ? -1 : static_cast<int> (value);
}

bool isPathCharacter (char c)
{
    return isDigit (c) || isLetter (c) || std::string ("-._~!$&'()*+,;=:@/?#").find (c) != std::string::npos;
}

/* A page may leave brackets in a query as they are; the system takes them only encoded. */
std::string withEncodedBrackets (const std::string& path)
{
    std::string encoded;
    for (const char c : path) {
        encoded += c == '[' ? "%5B" : c == ']' ? "%5D" : std::string (1, c);
    }
    return encoded;
}

bool decodePath (const std::string& path, std::string& decoded)
{
    for (std::size_t index = 0; index < path.size (); ++index) {
        if (path[index] != '%') {
            if (!isPathCharacter (path[index])) {
                return false;
            }
            decoded += path[index];
            continue;
        }
        if (index + 2 >= path.size ()) {
            return false;
        }
        const int high = hexValue (path[index + 1]);
        const int low = hexValue (path[index + 2]);
        if (high < 0 || low < 0) {
            return false;
        }
        decoded += static_cast<char> (high * 16 + low);
        index += 2;
    }
    return true;
}

bool hasHiddenCharacter (const std::string& decoded)
{
    return std::any_of (decoded.begin (), decoded.end (), [] (char c) {
        return static_cast<unsigned char> (c) < 0x20 || c == 0x7F || c == '\\';
    });
}

}

bool readWorkspaceOrigin (const std::string& address, std::string& origin)
{
    const std::string lower = lowerCased (address);
    const bool secure = startsWith (lower, Https);
    if (!secure && !startsWith (lower, Http)) {
        return false;
    }
    const std::string scheme = secure ? Https : Http;
    std::string authority = lower.substr (scheme.size ());
    if (!authority.empty () && authority.back () == '/') {
        authority.pop_back ();
    }
    const std::size_t colon = authority.find (':');
    const std::string host = authority.substr (0, colon);
    if (!isHostName (host) || (colon != std::string::npos && !isPort (authority.substr (colon + 1)))) {
        return false;
    }
    if (!secure && host != "localhost" && host != "127.0.0.1") {
        return false;
    }
    origin = scheme + authority;
    return true;
}

bool readInstalledOrigin (const std::string& installationJson, std::string& origin)
{
    JsonObject object;
    if (!parseJsonObject (installationJson, object)) {
        return false;
    }
    return readWorkspaceOrigin (object["workspaceUrl"].text, origin);
}

std::string startAddress (const std::string& origin, Language language)
{
    return origin + "/app/cad?lang=" + languageTag (language);
}

std::string placeAddress (const std::string& origin, WorkspacePlace place, Language language)
{
    const std::string task = startAddress (origin, language) + "&" + TaskParameter + "=";
    switch (place) {
        case WorkspacePlace::Installation: return origin + InstallationPlace;
        case WorkspacePlace::Lists: return task + ListsTask;
        case WorkspacePlace::Stamps: return task + StampsTask;
        case WorkspacePlace::Check: return task + CheckTask;
        case WorkspacePlace::Start: break;
    }
    return startAddress (origin, language);
}

bool browserAddress (const std::string& origin, const std::string& asked, std::string& address)
{
    const std::string path = withEncodedBrackets (asked);
    std::string decoded;
    if (path.empty () || path.size () > LongestPath || path[0] != '/' || !decodePath (path, decoded)) {
        return false;
    }
    if (startsWith (decoded, "//") || hasHiddenCharacter (decoded) || !isValidUtf8 (decoded)) {
        return false;
    }
    address = origin + path;
    return true;
}

bool webPageAddress (const std::string& asked, std::string& address)
{
    const std::string lower = lowerCased (asked);
    const std::string scheme = startsWith (lower, Https) ? Https : Http;
    if (!startsWith (lower, scheme) || asked.size () > LongestPath) {
        return false;
    }
    const std::size_t end = std::min (lower.find_first_of ("/?#", scheme.size ()), lower.size ());
    const std::string authority = lower.substr (scheme.size (), end - scheme.size ());
    const std::size_t colon = authority.find (':', authority.find (']') == std::string::npos ? 0 : authority.find (']'));
    const std::string host = authority.substr (0, colon);
    const std::string path = withEncodedBrackets (asked.substr (end));
    if ((!isHostName (host) && !isIpv6Literal (host)) || (colon != std::string::npos && !isPort (authority.substr (colon + 1))) ||
        !std::all_of (path.begin (), path.end (), [] (char c) { return isPathCharacter (c) || c == '%'; })) {
        return false;
    }
    address = asked.substr (0, end) + path;
    return true;
}

bool isUnderOrigin (const std::string& origin, const std::string& address)
{
    return startsWith (address, origin) &&
        (address.size () == origin.size () || std::string ("/?#").find (address[origin.size ()]) != std::string::npos);
}

bool isWorkspacePage (const std::string& origin, const std::string& address)
{
    return isUnderOrigin (origin, address) && !startsWith (address, origin + "/api/");
}

}
