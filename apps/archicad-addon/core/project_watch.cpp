#include "project_watch.hpp"

namespace workspace_panel {

void ProjectWatch::shown (const std::string& project)
{
    current = project;
    known = true;
}

bool ProjectWatch::needsReload (Event event, const std::string& project)
{
    const bool isOther = event == Event::New || (event == Event::Opened && (!known || project != current));
    shown (project);
    return isOther;
}

}
