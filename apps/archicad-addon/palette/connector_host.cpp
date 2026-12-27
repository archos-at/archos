#include "connector_host.hpp"

#include "connector_versions.hpp"
#include "devkit.hpp"
#include "pipe.hpp"

namespace workspace_panel {

ConnectorHost::ConnectorHost (const Installation& installation, MainThread& mainThread, const Texts& texts) :
    installation (installation),
    mainThread (mainThread),
    staged (installation.connectorProgram, connectorDataFolder ()),
    connectorSession (*this, texts)
{
}

bool ConnectorHost::connectorInstalled ()
{
    return fileExists (installation.connectorProgram);
}

Launch ConnectorHost::launchConnector ()
{
    child.reset ();
    const ConnectorChoice choice = staged.choose ();
    child = ChildProcess::start (
        { choice.program, connectorArguments (installation.origin, PipeVersion) },
        [this] (std::string line) { mainThread.post ([this, line] { connectorSession.connectorSaid (line); }); },
        [this] (int exitCode) { mainThread.post ([this, exitCode] { connectorSession.connectorExited (exitCode); }); },
        quitLine ());
    Launch launch;
    launch.started = child != nullptr;
    launch.stagedVersion = choice.stagedVersion;
    return launch;
}

bool ConnectorHost::markBad (const std::string& version, const std::string& reason)
{
    return staged.markBad (version, reason);
}

void ConnectorHost::writeToConnector (const std::string& line)
{
    if (child != nullptr) {
        child->write (line);
    }
}

bool ConnectorHost::ask (const Question& question)
{
    // Closing the alert counts as the second button, so there is none: only a click on the third one is a yes.
    const short clicked = DGAlert (DG_INFORMATION, uniText (question.title), uniText (question.question), uniText (question.explanation),
        uniText (question.no), GS::UniString (), uniText (question.yes));
    return clicked == DG_THIRD;
}

void ConnectorHost::runLater (std::int64_t delayMs, std::function<void ()> task)
{
    mainThread.postLater (delayMs, std::move (task));
}

std::int64_t ConnectorHost::nowMs ()
{
    return steadyMs ();
}

std::string ConnectorHost::machineTelemetry ()
{
    return workspace_panel::machineTelemetry ();
}

}
