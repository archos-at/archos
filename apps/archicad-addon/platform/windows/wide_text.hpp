#pragma once

#include <string>

namespace workspace_panel {

std::wstring wideText (const std::string& utf8);
std::string utf8Text (const std::wstring& wide);

}
