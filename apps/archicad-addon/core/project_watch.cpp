#include "project_watch.hpp"

namespace workspace_panel {

std::string projectName (const std::string& path)
{
    const std::size_t folder = path.find_last_of ("/\\:");
    const std::string file = folder == std::string::npos ? path : path.substr (folder + 1);
    const std::size_t extension = file.rfind ('.');
    return extension == std::string::npos || file.size () - extension != 4 ? file : file.substr (0, extension);
}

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
