#include "connector_host.hpp"

#include "devkit.hpp"

namespace workspace_panel {

ConnectorHost::ConnectorHost (const Installation& installation, MainThread& mainThread, const Texts& texts) :
    installation (installation),
    mainThread (mainThread),
    connectorSession (*this, texts)
{
}

bool ConnectorHost::connectorInstalled ()
{
    return fileExists (installation.connectorProgram);
}

bool ConnectorHost::launchConnector ()
{
    child.reset ();
    child = ChildProcess::start (
        { installation.connectorProgram, { "run", "--parent", "addon", "--workspace", installation.origin } },
        [this] (std::string line) { mainThread.post ([this, line] { connectorSession.connectorSaid (line); }); },
        [this] { mainThread.post ([this] { connectorSession.connectorExited (); }); },
        quitLine ());
    return child != nullptr;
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
