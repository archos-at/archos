#pragma once

#include <string>
#include <vector>

namespace workspace_panel {

struct StagedFolder {
    std::string name;
    std::string verified;
    bool bad = false;
};

bool isDottedVersion (const std::string& version);
bool isLaterVersion (const std::string& version, const std::string& than);
std::string versionOfBuild (const std::string& release, const std::string& buildNumber);
bool isVerifiedFor (const std::string& verified, const std::string& version, int pipe);
std::string newestHealthy (const std::vector<StagedFolder>& staged, const std::string& installedVersion, int pipe);
std::string badMark (const std::string& reason, const std::string& markedAt);
std::vector<std::string> connectorArguments (const std::string& workspace, int pipe);

}
