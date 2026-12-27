#pragma once

#include "connector_session.hpp"
#include "installation.hpp"
#include "machine_telemetry.hpp"
#include "platform.hpp"
#include "staged_connectors.hpp"

#include <memory>

namespace workspace_panel {

class ConnectorHost final : public SessionHost {
public:
    ConnectorHost (const Installation& installation, MainThread& mainThread, const Texts& texts);

    ConnectorSession& session () { return connectorSession; }

    bool connectorInstalled () override;
    Launch launchConnector () override;
    bool markBad (const std::string& version, const std::string& reason) override;
    void writeToConnector (const std::string& line) override;
    bool ask (const Question& question) override;
    void runLater (std::int64_t delayMs, std::function<void ()> task) override;
    std::int64_t nowMs () override;
    std::string machineTelemetry () override;

private:
    const Installation& installation;
    MainThread& mainThread;
    StagedConnectors staged;
    ConnectorSession connectorSession;
    std::unique_ptr<ChildProcess> child;
};

}
