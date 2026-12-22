#include "platform.hpp"

#include "descriptor.hpp"
#include "module_folder.hpp"

#include <cerrno>
#include <ctime>

#include <dlfcn.h>
#include <sys/stat.h>

namespace workspace_panel {

namespace {

const off_t LongestFile = 64 * 1024;

}

std::string addOnFolder ()
{
    Dl_info module = {};
    if (dladdr (reinterpret_cast<const void*> (&addOnFolder), &module) == 0 || module.dli_fname == nullptr) {
        return std::string ();
    }
    return folderOfModule (module.dli_fname);
}

std::string pathInFolder (const std::string& folder, const std::vector<std::string>& names)
{
    std::string path = folder;
    for (const std::string& name : names) {
        path += "/" + name;
    }
    return path;
}

std::string connectorProgramName ()
{
    return "cad-connector";
}

bool fileExists (const std::string& path)
{
    struct stat found = {};
    return stat (path.c_str (), &found) == 0 && S_ISREG (found.st_mode);
}

std::int64_t fileChangedAt (const std::string& path)
{
    struct stat found = {};
    return stat (path.c_str (), &found) == 0 ? static_cast<std::int64_t> (found.st_mtime) : 0;
}

bool readSmallFile (const std::string& path, std::string& contents)
{
    const Descriptor file (open (path.c_str (), O_RDONLY | O_CLOEXEC));
    struct stat found = {};
    if (!file || fstat (file.get (), &found) != 0 || !S_ISREG (found.st_mode) || found.st_size > LongestFile) {
        return false;
    }
    contents.assign (static_cast<std::size_t> (found.st_size), '\0');
    std::size_t filled = 0;
    while (filled < contents.size ()) {
        const ssize_t count = read (file.get (), &contents[filled], contents.size () - filled);
        if (count > 0) {
            filled += static_cast<std::size_t> (count);
        } else if (count == 0 || errno != EINTR) {
            return false;
        }
    }
    return true;
}

std::int64_t steadyMs ()
{
    timespec now = {};
    clock_gettime (CLOCK_MONOTONIC, &now);
    return static_cast<std::int64_t> (now.tv_sec) * 1000 + now.tv_nsec / 1000000;
}

}
