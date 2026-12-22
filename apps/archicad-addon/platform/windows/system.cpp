#include "platform.hpp"

#include "handle.hpp"
#include "wide_text.hpp"

#include <windows.h>

#include <shellapi.h>

namespace workspace_panel {

namespace {

const DWORD LongestFile = 64 * 1024;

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

std::int64_t steadyMs ()
{
    return static_cast<std::int64_t> (GetTickCount64 ());
}

}
