#include "module_folder.hpp"

namespace workspace_panel {

namespace {

const std::string InsideBundle = ".bundle/Contents/MacOS";

std::string parent (const std::string& path)
{
    const std::size_t slash = path.find_last_of ('/');
    return slash == std::string::npos ? "." : path.substr (0, slash);
}

}

std::string folderOfModule (const std::string& library)
{
    const std::string folder = parent (library);
    const bool inBundle = folder.size () > InsideBundle.size () &&
        folder.compare (folder.size () - InsideBundle.size (), InsideBundle.size (), InsideBundle) == 0;
    return inBundle ? parent (folder.substr (0, folder.size () - InsideBundle.size ())) : folder;
}

}
