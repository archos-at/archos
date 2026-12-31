#pragma once

#include "texts.hpp"

#include <string>

namespace workspace_panel {

enum class Theme { Light, Dark };

std::string loadingPage (const Texts& texts, Theme theme, Language language);
std::string unreachablePage (const Texts& texts, Theme theme, Language language, const std::string& origin, const std::string& address);
std::string badAddressPage (const Texts& texts, Theme theme, Language language);
std::string bluetoothRefusal ();
std::string lifeQuestion (const std::string& origin);

}
