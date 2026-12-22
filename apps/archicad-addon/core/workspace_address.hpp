#pragma once

#include "texts.hpp"

#include <string>

namespace workspace_panel {

bool readWorkspaceOrigin (const std::string& address, std::string& origin);
bool readInstalledOrigin (const std::string& installationJson, std::string& origin);
std::string startAddress (const std::string& origin, Language language);
bool browserAddress (const std::string& origin, const std::string& path, std::string& address);
bool isUnderOrigin (const std::string& origin, const std::string& address);

}
