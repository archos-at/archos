#pragma once

#include <string>

namespace workspace_panel {

enum class ConnectorState { Starting, NotConnected, Connecting, Connected, Offline, Problem, AskingThePerson };

struct OptionalText {
    bool present = false;
    std::string text;

    OptionalText () = default;
    OptionalText (const std::string& text) : present (true), text (text) {}
};

struct ConnectorStatus {
    ConnectorState state = ConnectorState::Starting;
    OptionalText personName;
    OptionalText organizationName;
    OptionalText projectName;
    OptionalText message;
    OptionalText reason;
    OptionalText telemetry;
    OptionalText openProject;
};

struct ConnectorMessage {
    enum class Kind { Unreadable, Status, Confirm };
    Kind kind = Kind::Unreadable;
    ConnectorStatus status;
    std::string personName;
    std::string organizationName;
};

ConnectorMessage readConnectorLine (const std::string& line);
std::string statusLine (const ConnectorStatus& status);

bool isUsableCode (const std::string& code);
std::string enrollLine (const std::string& code);
std::string confirmedLine (bool yes);
std::string quitLine ();

}
