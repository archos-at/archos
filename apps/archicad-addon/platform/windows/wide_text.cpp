#include "wide_text.hpp"

#include <windows.h>

namespace workspace_panel {

std::wstring wideText (const std::string& utf8)
{
    const int length = MultiByteToWideChar (CP_UTF8, 0, utf8.data (), static_cast<int> (utf8.size ()), nullptr, 0);
    std::wstring wide (static_cast<std::size_t> (length), L'\0');
    if (length > 0) {
        MultiByteToWideChar (CP_UTF8, 0, utf8.data (), static_cast<int> (utf8.size ()), &wide[0], length);
    }
    return wide;
}

std::string utf8Text (const std::wstring& wide)
{
    const int length = WideCharToMultiByte (CP_UTF8, 0, wide.data (), static_cast<int> (wide.size ()), nullptr, 0, nullptr, nullptr);
    std::string utf8 (static_cast<std::size_t> (length), '\0');
    if (length > 0) {
        WideCharToMultiByte (CP_UTF8, 0, wide.data (), static_cast<int> (wide.size ()), &utf8[0], length, nullptr, nullptr);
    }
    return utf8;
}

}
