#pragma once

#include <string>

namespace workspace_panel {

/** The name Archicad gives a project saved at this path; empty for one never saved. */
std::string projectName (const std::string& path);

class ProjectWatch {
public:
    enum class Event { New, Opened, Saved };

    void shown (const std::string& project);
    bool needsReload (Event event, const std::string& project);

private:
    std::string current;
    bool known = false;
};

}
