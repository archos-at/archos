#pragma once

#include <string>

namespace workspace_panel {

struct Installation {
    std::string connectorProgram;
    std::string origin;

    bool hasAddress () const { return !origin.empty (); }
};

Installation readInstallation ();

}
