#pragma once

#include <string>

namespace workspace_panel {

struct ConnectorChoice {
    std::string program;
    std::string stagedVersion;
};

class StagedConnectors {
public:
    StagedConnectors (const std::string& installedProgram, const std::string& dataFolder);

    std::string installedVersion () const;
    ConnectorChoice choose () const;
    bool markBad (const std::string& version, const std::string& reason) const;

private:
    std::string installedProgram;
    std::string versionsFolder;
};

}
