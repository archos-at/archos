#include "connector_session.hpp"

#include "project_watch.hpp"

namespace workspace_panel {

ConnectorSession::ConnectorSession (SessionHost& host, const Texts& texts) :
    host (host),
    texts (texts)
{
}

void ConnectorSession::start ()
{
    if (phase == Phase::Running) {
        return;
    }
    if (!host.connectorInstalled ()) {
        giveUp (texts.connectorMissing, "connector_missing");
        return;
    }
    phase = Phase::Running;
    codeSent = false;
    ++launches;
    lastStatus = ConnectorStatus ();
    restarts.started (host.nowMs ());
    if (!host.launchConnector ()) {
        restartOrGiveUp ();
    }
}

void ConnectorSession::retryAfterProblem ()
{
    if (phase == Phase::GivenUp) {
        restarts.reset ();
        start ();
    }
}

void ConnectorSession::connectorExited ()
{
    if (phase == Phase::Running) {
        restartOrGiveUp ();
    }
}

void ConnectorSession::restartOrGiveUp ()
{
    std::int64_t delayMs = 0;
    codeSent = false;
    if (!restarts.delayAfterExit (host.nowMs (), delayMs)) {
        giveUp (texts.connectorStopped, "connector_stopped");
        return;
    }
    phase = Phase::Waiting;
    lastStatus = ConnectorStatus ();
    host.runLater (delayMs, [this] {
        if (phase == Phase::Waiting) {
            start ();
        }
    });
}

void ConnectorSession::giveUp (const std::string& message, const std::string& reason)
{
    phase = Phase::GivenUp;
    lastStatus = ConnectorStatus ();
    lastStatus.state = ConnectorState::Problem;
    lastStatus.message = OptionalText (message);
    lastStatus.reason = OptionalText (reason);
    const int givenUpAfter = launches;
    host.runLater (RetryMs, [this, givenUpAfter] {
        if (launches == givenUpAfter) {
            retryAfterProblem ();
        }
    });
}

void ConnectorSession::connectorSaid (const std::string& line)
{
    if (phase != Phase::Running) {
        return;
    }
    const ConnectorMessage message = readConnectorLine (line);
    if (message.kind == ConnectorMessage::Kind::Status) {
        lastStatus = message.status;
    } else if (message.kind == ConnectorMessage::Kind::Confirm) {
        askToConnect (message.personName, message.organizationName);
    }
}

bool ConnectorSession::canAsk () const
{
    return phase == Phase::Running && !asking && !(declined && host.nowMs () - declinedAtMs < QuietMs);
}

bool ConnectorSession::askPerson (const Question& question)
{
    asking = true;
    const bool yes = host.ask (question);
    asking = false;
    declined = !yes;
    declinedAtMs = host.nowMs ();
    return yes;
}

bool ConnectorSession::connect (const std::string& code)
{
    const bool tooSoon = codeSent && host.nowMs () - codeSentAtMs < QuietMs;
    if (!canAsk () || tooSoon || !isUsableCode (code)) {
        return false;
    }
    codeSent = true;
    codeSentAtMs = host.nowMs ();
    host.writeToConnector (enrollLine (code));
    return true;
}

void ConnectorSession::askToConnect (const std::string& personName, const std::string& organizationName)
{
    if (!codeSent || asking) {
        host.writeToConnector (confirmedLine (false));
        return;
    }
    const int askedDuring = launches;
    std::string question = fillIn (texts.connectQuestion, "{person}", singleLineName (personName));
    question = fillIn (question, "{organization}", singleLineName (organizationName));
    const bool yes = askPerson ({ texts.connectTitle, question, texts.connectExplanation, texts.connectYes, texts.connectNo });
    if (phase == Phase::Running && launches == askedDuring) {
        codeSent = false;
        host.writeToConnector (confirmedLine (yes));
    }
}

bool ConnectorSession::disconnect ()
{
    const bool nothingToEnd = lastStatus.state == ConnectorState::Starting || lastStatus.state == ConnectorState::NotConnected;
    if (nothingToEnd || !canAsk ()) {
        return false;
    }
    host.runLater (0, [this] { askToDisconnect (); });
    return true;
}

void ConnectorSession::askToDisconnect ()
{
    if (!canAsk ()) {
        return;
    }
    const int askedDuring = launches;
    const bool yes = askPerson ({
        texts.disconnectTitle, texts.disconnectQuestion, texts.disconnectExplanation, texts.disconnectYes, texts.disconnectNo,
    });
    if (yes && phase == Phase::Running && launches == askedDuring) {
        host.writeToConnector (leaveLine ());
    }
}

void ConnectorSession::projectShown (const std::string& path)
{
    openProject = OptionalText (projectName (path));
}

std::string ConnectorSession::status () const
{
    ConnectorStatus shown = lastStatus;
    shown.openProject = openProject;
    return statusLine (shown);
}

}
