#pragma once

#include "check.hpp"
#include "connector_versions.hpp"
#include "pipe.hpp"
#include "platform.hpp"
#include "staged_connectors.hpp"

namespace checks {

template <typename MakeFolder>
void choosesTheNewestHealthyConnector (const std::string& root, MakeFolder makeFolder)
{
    using namespace workspace_panel;
    const std::string installed = pathInFolder (root, { "installed", "cad-connector" });
    for (const std::string& folder : { pathInFolder (root, { "installed" }), installed, pathInFolder (installed, { "_internal" }),
             pathInFolder (installed, { "_internal", "cad_connector" }) }) {
        makeFolder (folder);
    }
    CHECK (writeSmallFile (pathInFolder (installed, { "_internal", "cad_connector", "build_number" }), "148\n"));
    const std::string installedProgram = pathInFolder (installed, { connectorProgramName () });
    CHECK (writeSmallFile (installedProgram, "program"));
    const std::string data = pathInFolder (root, { "data" });
    const std::string versions = pathInFolder (data, { VersionsFolder });
    const StagedConnectors staged (installedProgram, data);
    CHECK_EQUAL (staged.installedVersion (), versionOfBuild (ConnectorRelease, "148"));
    CHECK_EQUAL (staged.choose ().program, installedProgram);
    CHECK (foldersIn (versions).empty ());

    makeFolder (data);
    makeFolder (versions);
    const auto stage = [&] (const std::string& build, const std::string& suffix, int pipe, bool withProgram) {
        const std::string version = versionOfBuild (ConnectorRelease, build);
        const std::string folder = pathInFolder (versions, { version + suffix });
        makeFolder (folder);
        makeFolder (pathInFolder (folder, { "cad-connector" }));
        writeSmallFile (pathInFolder (folder, { VerifiedFile }),
            "{\"version\":\"" + version + "\",\"sha256\":\"" + std::string (64, 'a') + "\",\"addonPipe\":" + std::to_string (pipe) + "}");
        if (withProgram) {
            writeSmallFile (pathInFolder (folder, { "cad-connector", connectorProgramName () }), "program");
        }
        return version;
    };
    stage ("147", "", PipeVersion, true);
    const std::string usable = stage ("149", "", PipeVersion, true);
    stage ("150", "", PipeVersion + 1, true);
    stage ("151", "", PipeVersion, false);
    stage ("152", ".partial", PipeVersion, true);
    const std::string newest = stage ("153", "", PipeVersion, true);
    CHECK (writeSmallFile (pathInFolder (versions, { versionOfBuild (ConnectorRelease, "154") }), "a file, not a folder"));
    CHECK_EQUAL (foldersIn (versions).size (), 6u);

    ConnectorChoice choice = staged.choose ();
    CHECK_EQUAL (choice.stagedVersion, newest);
    CHECK_EQUAL (choice.program, pathInFolder (versions, { newest, "cad-connector", connectorProgramName () }));

    CHECK (staged.markBad (newest, "no_status"));
    std::string mark;
    CHECK (readSmallFile (pathInFolder (versions, { newest, BadFile }), mark));
    CHECK (mark.find ("\"reason\":\"no_status\"") != std::string::npos);
    CHECK (mark.find ("\"markedAt\":\"20") != std::string::npos);
    choice = staged.choose ();
    CHECK_EQUAL (choice.stagedVersion, usable);

    CHECK (staged.markBad (usable, "exits"));
    choice = staged.choose ();
    CHECK_EQUAL (choice.program, installedProgram);
    CHECK (choice.stagedVersion.empty ());
    CHECK (!staged.markBad ("..", "exits"));
    CHECK (!staged.markBad (versionOfBuild (ConnectorRelease, "160"), "exits"));
}

inline void replacesASmallFileWhole (const std::string& folder)
{
    using namespace workspace_panel;
    const std::string path = pathInFolder (folder, { "replaced.json" });
    CHECK (writeSmallFile (path, "a longer first text"));
    CHECK (writeSmallFile (path, "short"));
    std::string contents;
    CHECK (readSmallFile (path, contents));
    CHECK_EQUAL (contents, "short");
    CHECK (!fileExists (path + ".new"));
    CHECK (!writeSmallFile (pathInFolder (folder, { "missing", "file.json" }), "x"));
}

}
