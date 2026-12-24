#include "staged_connectors.hpp"

#include "connector_versions.hpp"
#include "pipe.hpp"
#include "platform.hpp"

namespace workspace_panel {

namespace {

std::string folderOf (const std::string& path)
{
    const std::size_t end = path.find_last_of ("/\\");
    return end == std::string::npos ? std::string () : path.substr (0, end);
}

std::string programIn (const std::string& versionsFolder, const std::string& version)
{
    return pathInFolder (versionsFolder, { version, "cad-connector", connectorProgramName () });
}

}

StagedConnectors::StagedConnectors (const std::string& installedProgram, const std::string& dataFolder) :
    installedProgram (installedProgram),
    versionsFolder (pathInFolder (dataFolder, { VersionsFolder }))
{
}

std::string StagedConnectors::installedVersion () const
{
    std::string buildNumber;
    readSmallFile (pathInFolder (folderOf (installedProgram), { "_internal", "cad_connector", "build_number" }), buildNumber);
    return versionOfBuild (ConnectorRelease, buildNumber);
}

ConnectorChoice StagedConnectors::choose () const
{
    std::vector<StagedFolder> staged;
    for (const std::string& name : foldersIn (versionsFolder)) {
        StagedFolder folder;
        folder.name = name;
        folder.bad = fileExists (pathInFolder (versionsFolder, { name, BadFile })) || !fileExists (programIn (versionsFolder, name));
        readSmallFile (pathInFolder (versionsFolder, { name, VerifiedFile }), folder.verified);
        staged.push_back (folder);
    }
    const std::string newest = newestHealthy (staged, installedVersion (), PipeVersion);
    if (newest.empty ()) {
        return { installedProgram, std::string () };
    }
    return { programIn (versionsFolder, newest), newest };
}

bool StagedConnectors::markBad (const std::string& version, const std::string& reason) const
{
    return isDottedVersion (version) && writeSmallFile (pathInFolder (versionsFolder, { version, BadFile }), badMark (reason, utcNow ()));
}

}
