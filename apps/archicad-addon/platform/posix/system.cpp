#include "platform.hpp"

#include "descriptor.hpp"
#include "module_folder.hpp"
#include "pipe.hpp"

#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <ctime>

#include <dirent.h>
#include <dlfcn.h>
#include <sys/stat.h>

namespace workspace_panel {

namespace {

const off_t LongestFile = 64 * 1024;
const mode_t FileMode = 0644;

std::string environmentValue (const char* name)
{
    const char* const value = std::getenv (name);
    return value != nullptr ? value : "";
}

bool writeAll (int file, const std::string& contents)
{
    std::size_t written = 0;
    while (written < contents.size ()) {
        const ssize_t count = ::write (file, contents.data () + written, contents.size () - written);
        if (count > 0) {
            written += static_cast<std::size_t> (count);
        } else if (count < 0 && errno != EINTR) {
            return false;
        }
    }
    return true;
}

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

bool writeSmallFile (const std::string& path, const std::string& contents)
{
    const std::string written = path + ".new";
    bool complete = false;
    {
        const Descriptor file (open (written.c_str (), O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, FileMode));
        complete = file && writeAll (file.get (), contents) && fsync (file.get ()) == 0;
    }
    if (!complete || rename (written.c_str (), path.c_str ()) != 0) {
        unlink (written.c_str ());
        return false;
    }
    return true;
}

std::vector<std::string> foldersIn (const std::string& folder)
{
    std::vector<std::string> names;
    DIR* const listing = opendir (folder.c_str ());
    if (listing == nullptr) {
        return names;
    }
    while (const dirent* const entry = readdir (listing)) {
        const std::string name = entry->d_name;
        struct stat found = {};
        if (name != "." && name != ".." && lstat (pathInFolder (folder, { name }).c_str (), &found) == 0 && S_ISDIR (found.st_mode)) {
            names.push_back (name);
        }
    }
    closedir (listing);
    return names;
}

std::string connectorDataFolder ()
{
    const std::string chosen = environmentValue ("CAD_CONNECTOR_HOME");
    if (!chosen.empty ()) {
        return chosen;
    }
#if defined (__APPLE__)
    return pathInFolder (environmentValue ("HOME"), { "Library", "Application Support", ProductName, "Connector" });
#else
    const std::string state = environmentValue ("XDG_STATE_HOME");
    return pathInFolder (state.empty () ? pathInFolder (environmentValue ("HOME"), { ".local", "state" }) : state, { "cad-connector" });
#endif
}

std::string utcNow ()
{
    const std::time_t now = std::time (nullptr);
    std::tm parts = {};
    char text[32] = {};
    gmtime_r (&now, &parts);
    std::strftime (text, sizeof (text), "%Y-%m-%dT%H:%M:%SZ", &parts);
    return text;
}

std::int64_t steadyMs ()
{
    timespec now = {};
    clock_gettime (CLOCK_MONOTONIC, &now);
    return static_cast<std::int64_t> (now.tv_sec) * 1000 + now.tv_nsec / 1000000;
}

}
