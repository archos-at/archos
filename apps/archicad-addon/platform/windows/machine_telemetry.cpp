#include "machine_telemetry.hpp"

#include "machine_policy.hpp"
#include "platform.hpp"
#include "wide_text.hpp"

#include <windows.h>

namespace workspace_panel {

namespace {

const DWORD LongestEnvironmentValue = 32767;

PolicyPlace registryPlace (HKEY root)
{
    HKEY key = nullptr;
    const LSTATUS opened = RegOpenKeyExW (root, wideText (policyKey ()).c_str (), 0, KEY_READ, &key);
    if (opened == ERROR_FILE_NOT_FOUND) {
        return PolicyPlace ();
    }
    if (opened != ERROR_SUCCESS) {
        return unreadablePlace ();
    }
    wchar_t said[16] = {};
    DWORD type = REG_NONE;
    DWORD size = sizeof (said);
    const LSTATUS read = RegQueryValueExW (key, wideText (TelemetrySetting).c_str (), nullptr, &type, reinterpret_cast<LPBYTE> (said), &size);
    RegCloseKey (key);
    PolicyPlace place;
    if (read == ERROR_SUCCESS && (type == REG_SZ || type == REG_EXPAND_SZ)) {
        const std::wstring text (said, size / sizeof (wchar_t));
        place.telemetry = utf8Text (text.substr (0, text.find (L'\0')));
    } else if (read != ERROR_SUCCESS && read != ERROR_FILE_NOT_FOUND && read != ERROR_MORE_DATA) {
        return unreadablePlace ();
    }
    return place;
}

std::wstring writtenPolicy ()
{
    std::wstring path (LongestEnvironmentValue + 1, L'\0');
    const DWORD length = GetEnvironmentVariableW (wideText (WrittenPolicy).c_str (), &path[0], static_cast<DWORD> (path.size ()));
    path.resize (length < path.size () ? length : 0);
    return path;
}

}

std::string machineTelemetry ()
{
    const std::wstring written = writtenPolicy ();
    if (written.empty ()) {
        return telemetryFrom ({ registryPlace (HKEY_LOCAL_MACHINE), registryPlace (HKEY_CURRENT_USER) });
    }
    std::string contents;
    return telemetryFrom ({ readSmallFile (utf8Text (written), contents) ? writtenPlace (contents) : unreadablePlace () });
}

}
