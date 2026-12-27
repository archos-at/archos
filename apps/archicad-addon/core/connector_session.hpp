#pragma once

#include "connector_messages.hpp"
#include "restart_policy.hpp"
#include "texts.hpp"

#include <cstdint>
#include <functional>
#include <map>
#include <string>

namespace workspace_panel {

struct Question {
    std::string title;
    std::string question;
    std::string explanation;
    std::string yes;
    std::string no;
};

struct Launch {
    bool started = false;
    std::string stagedVersion;
};

class SessionHost {
public:
    virtual ~SessionHost () = default;

    virtual bool connectorInstalled () = 0;
    virtual Launch launchConnector () = 0;
    virtual bool markBad (const std::string& version, const std::string& reason) = 0;
    virtual void writeToConnector (const std::string& line) = 0;
    virtual bool ask (const Question& question) = 0;
    virtual void runLater (std::int64_t delayMs, std::function<void ()> task) = 0;
    virtual std::int64_t nowMs () = 0;
    virtual std::string machineTelemetry () = 0;
};

class ConnectorSession {
public:
    static const std::int64_t QuietMs = 2000;
    static const std::int64_t RetryMs = 60 * 1000;

    ConnectorSession (SessionHost& host, const Texts& texts);

    void start ();
    void retryAfterProblem ();
    void connectorSaid (const std::string& line);
    void connectorExited (int exitCode);

    bool connect (const std::string& code);
    void projectShown (const std::string& path);
    std::string status () const;

private:
    enum class Phase { Idle, Running, Waiting, GivenUp };

    SessionHost& host;
    const Texts& texts;
    ConnectorStatus lastStatus;
    OptionalText openProject;
    OptionalText ownTelemetry;
    RestartPolicy restarts;
    Phase phase = Phase::Idle;
    int launches = 0;
    std::string runningStaged;
    bool heardStatus = false;
    std::int64_t launchedAtMs = 0;
    std::map<std::string, int> shortRuns;
    bool codeSent = false;
    bool asking = false;
    bool declined = false;
    std::int64_t declinedAtMs = 0;
    std::int64_t codeSentAtMs = 0;

    void restartOrGiveUp ();
    void startAgainAtOnce ();
    void fallBack (const std::string& reason);
    void watchForFirstStatus ();
    void giveUp (const std::string& message, const std::string& reason);
    bool canAsk () const;
    bool askPerson (const Question& question);
    void askToConnect (const std::string& personName, const std::string& organizationName);
};

}
