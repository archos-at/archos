#pragma once

#include <cstdint>
#include <string>

namespace workspace_panel {

struct Installation {
    std::string connectorProgram;
    std::string origin;
    std::int64_t installedAt = 0;

    bool hasAddress () const { return !origin.empty (); }
};

Installation readInstallation ();

}
