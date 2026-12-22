#include "installation.hpp"

#include "platform.hpp"
#include "workspace_address.hpp"

namespace workspace_panel {

Installation readInstallation ()
{
    const std::string folder = addOnFolder ();
    const std::string settings = pathInFolder (folder, { "installation.json" });
    Installation installation;
    installation.connectorProgram = pathInFolder (folder, { "cad-connector", connectorProgramName () });
    installation.installedAt = fileChangedAt (installation.connectorProgram);
    if (!fileExists (settings)) {
        readWorkspaceOrigin (DEFAULT_WORKSPACE_URL, installation.origin);
        return installation;
    }
    std::string contents;
    if (readSmallFile (settings, contents)) {
        readInstalledOrigin (contents, installation.origin);
    }
    return installation;
}

}
