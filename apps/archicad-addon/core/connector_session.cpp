#include "connector_session.hpp"

#include "pipe.hpp"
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
    ownTelemetry = OptionalText (host.machineTelemetry ());
    if (!host.connectorInstalled ()) {
        giveUp (texts.connectorMissing, "connector_missing");
        return;
    }
    phase = Phase::Running;
    codeSent = false;
    ++launches;
    lastStatus = ConnectorStatus ();
    heardStatus = false;
    launchedAtMs = host.nowMs ();
    restarts.started (launchedAtMs);
    const Launch launch = host.launchConnector ();
    runningStaged = launch.stagedVersion;
    if (!launch.started) {
        if (runningStaged.empty ()) {
            restartOrGiveUp ();
        } else {
            fallBack ("exits");
        }
        return;
    }
    if (!runningStaged.empty ()) {
        watchForFirstStatus ();
    }
}

void ConnectorSession::watchForFirstStatus ()
{
    const int launchedAs = launches;
    host.runLater (FirstStatusMs, [this, launchedAs] {
        if (phase == Phase::Running && launches == launchedAs && !heardStatus && !runningStaged.empty ()) {
            fallBack ("no_status");
        }
    });
}

void ConnectorSession::fallBack (const std::string& reason)
{
    const bool marked = host.markBad (runningStaged, reason);
    runningStaged.clear ();
    if (marked) {
        startAgainAtOnce ();
    } else {
        restartOrGiveUp ();
    }
}

void ConnectorSession::startAgainAtOnce ()
{
    phase = Phase::Idle;
    start ();
}

void ConnectorSession::retryAfterProblem ()
{
    if (phase == Phase::GivenUp) {
        restarts.reset ();
        start ();
    }
}

void ConnectorSession::connectorExited (int exitCode)
{
    if (phase != Phase::Running) {
        return;
    }
    const std::int64_t nowMs = host.nowMs ();
    if (exitCode == NewerConnectorExit && restarts.startsNewerAtOnce (nowMs)) {
        startAgainAtOnce ();
        return;
    }
    if (!runningStaged.empty () && nowMs - launchedAtMs < ShortRunMs && ++shortRuns[runningStaged] >= ShortRunsUntilBad) {
        fallBack ("exits");
        return;
    }
    restartOrGiveUp ();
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
        heardStatus = true;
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

void ConnectorSession::projectShown (const std::string& path)
{
    openProject = OptionalText (projectName (path));
}

std::string ConnectorSession::status () const
{
    ConnectorStatus shown = lastStatus;
    if (asking) {
        shown.state = ConnectorState::AskingThePerson;
    }
    shown.openProject = openProject;
    if (!shown.telemetry.present) {
        shown.telemetry = ownTelemetry;
    }
    return statusLine (shown);
}

}
