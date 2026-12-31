#pragma once

#include "texts.hpp"

#include <string>

namespace workspace_panel {

enum class WorkspacePlace { Start, Installation, Lists, Stamps, Check };

bool readWorkspaceOrigin (const std::string& address, std::string& origin);
bool readInstalledOrigin (const std::string& installationJson, std::string& origin);
std::string startAddress (const std::string& origin, Language language);
std::string placeAddress (const std::string& origin, WorkspacePlace place, Language language);
bool browserAddress (const std::string& origin, const std::string& asked, std::string& address);
/* A web address a system browser may be handed: nothing in it can end a command line. */
bool webPageAddress (const std::string& asked, std::string& address);
bool isUnderOrigin (const std::string& origin, const std::string& address);
/* A page of the workspace itself: no sign-in elsewhere, and no bare answer of one of its doors. */
bool isWorkspacePage (const std::string& origin, const std::string& address);

}
