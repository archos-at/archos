#pragma once

#include <string>

namespace workspace_panel {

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
