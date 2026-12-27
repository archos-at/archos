#include "platform.hpp"

#include "handle.hpp"
#include "pipe.hpp"
#include "wide_text.hpp"

#include <windows.h>

#include <cstdio>

#include <shellapi.h>

namespace workspace_panel {

namespace {

const DWORD LongestFile = 64 * 1024;

std::string environmentValue (const wchar_t* name)
{
    std::wstring value (32768, L'\0');
    value.resize (GetEnvironmentVariableW (name, &value[0], static_cast<DWORD> (value.size ())));
    return utf8Text (value);
}

}

std::string addOnFolder ()
{
    HMODULE module = nullptr;
    GetModuleHandleExW (GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
        reinterpret_cast<LPCWSTR> (&addOnFolder), &module);
    std::wstring path (32768, L'\0');
    path.resize (GetModuleFileNameW (module, &path[0], static_cast<DWORD> (path.size ())));
    return utf8Text (path.substr (0, path.find_last_of (L'\\')));
}

std::string pathInFolder (const std::string& folder, const std::vector<std::string>& names)
{
    std::string path = folder;
    for (const std::string& name : names) {
        path += "\\" + name;
    }
    return path;
}

std::string connectorProgramName ()
{
    return "cad-connector.exe";
}

bool fileExists (const std::string& path)
{
    const DWORD attributes = GetFileAttributesW (wideText (path).c_str ());
    return attributes != INVALID_FILE_ATTRIBUTES && (attributes & FILE_ATTRIBUTE_DIRECTORY) == 0;
}

std::int64_t fileChangedAt (const std::string& path)
{
    WIN32_FILE_ATTRIBUTE_DATA found = {};
    if (!GetFileAttributesExW (wideText (path).c_str (), GetFileExInfoStandard, &found)) {
        return 0;
    }
    return (static_cast<std::int64_t> (found.ftLastWriteTime.dwHighDateTime) << 32) | found.ftLastWriteTime.dwLowDateTime;
}

bool readSmallFile (const std::string& path, std::string& contents)
{
    const Handle file (CreateFileW (wideText (path).c_str (), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr));
    LARGE_INTEGER size = {};
    if (!file || !GetFileSizeEx (file.get (), &size) || size.QuadPart > LongestFile) {
        return false;
    }
    contents.assign (static_cast<std::size_t> (size.QuadPart), '\0');
    DWORD count = 0;
    return contents.empty () || (ReadFile (file.get (), &contents[0], static_cast<DWORD> (contents.size ()), &count, nullptr) && count == contents.size ());
}

bool writeSmallFile (const std::string& path, const std::string& contents)
{
    const std::wstring written = wideText (path + ".new");
    bool complete = false;
    {
        const Handle file (CreateFileW (written.c_str (), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr));
        DWORD count = 0;
        complete = file && (contents.empty () || WriteFile (file.get (), contents.data (), static_cast<DWORD> (contents.size ()), &count, nullptr)) &&
            count == contents.size () && FlushFileBuffers (file.get ());
    }
    if (!complete || !MoveFileExW (written.c_str (), wideText (path).c_str (), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
        DeleteFileW (written.c_str ());
        return false;
    }
    return true;
}

std::vector<std::string> foldersIn (const std::string& folder)
{
    std::vector<std::string> names;
    WIN32_FIND_DATAW found = {};
    const HANDLE listing = FindFirstFileW (wideText (pathInFolder (folder, { "*" })).c_str (), &found);
    if (listing == INVALID_HANDLE_VALUE) {
        return names;
    }
    do {
        const std::wstring name = found.cFileName;
        const bool isFolder = (found.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0 && (found.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) == 0;
        if (isFolder && name != L"." && name != L"..") {
            names.push_back (utf8Text (name));
        }
    } while (FindNextFileW (listing, &found));
    FindClose (listing);
    return names;
}

std::string connectorDataFolder ()
{
    const std::string chosen = environmentValue (L"CAD_CONNECTOR_HOME");
    return chosen.empty () ? pathInFolder (environmentValue (L"LOCALAPPDATA"), { ProductName, "Connector" }) : chosen;
}

std::string utcNow ()
{
    SYSTEMTIME now = {};
    GetSystemTime (&now);
    char text[32] = {};
    const auto number = [] (WORD part) { return static_cast<unsigned> (part); };
    std::snprintf (text, sizeof (text), "%04u-%02u-%02uT%02u:%02u:%02uZ", number (now.wYear), number (now.wMonth), number (now.wDay),
        number (now.wHour), number (now.wMinute), number (now.wSecond));
    return text;
}

void openInSystemBrowser (const std::string& address)
{
    const std::wstring wide = wideText (address);
    SHELLEXECUTEINFOW execute = {};
    execute.cbSize = sizeof (execute);
    execute.fMask = SEE_MASK_ASYNCOK | SEE_MASK_FLAG_NO_UI;
    execute.lpVerb = L"open";
    execute.lpFile = wide.c_str ();
    execute.nShow = SW_SHOWNORMAL;
    ShellExecuteExW (&execute);
}

bool canUseBluetooth ()
{
    return true;
}

std::int64_t steadyMs ()
{
    return static_cast<std::int64_t> (GetTickCount64 ());
}

}
