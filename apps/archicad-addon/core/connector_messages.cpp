#include "connector_messages.hpp"

#include "json_object.hpp"

#include <algorithm>
#include <utility>

namespace workspace_panel {

namespace {

const std::size_t LongestCode = 4096;

const std::pair<ConnectorState, const char*> stateNames[] = {
    { ConnectorState::Starting, "starting" },
    { ConnectorState::NotConnected, "not-connected" },
    { ConnectorState::Connecting, "connecting" },
    { ConnectorState::Connected, "connected" },
    { ConnectorState::Offline, "offline" },
    { ConnectorState::Problem, "problem" },
    { ConnectorState::AskingThePerson, "asking" },
};

const char* stateName (ConnectorState state)
{
    for (const auto& entry : stateNames) {
        if (entry.first == state) {
            return entry.second;
        }
    }
    return "problem";
}

bool readState (const JsonObject& object, ConnectorState& state)
{
    const auto found = object.find ("state");
    if (found == object.end ()) {
        return false;
    }
    for (const auto& entry : stateNames) {
        if (entry.first != ConnectorState::AskingThePerson && found->second.text == entry.second) {
            state = entry.first;
            return true;
        }
    }
    return false;
}

OptionalText readText (const JsonObject& object, const char* key)
{
    const auto found = object.find (key);
    if (found == object.end () || found->second.kind != JsonValue::Kind::Text) {
        return OptionalText ();
    }
    return OptionalText (found->second.text);
}

std::string member (const char* key, const OptionalText& value)
{
    return "," + quoteJson (key) + ":" + (value.present ? quoteJson (value.text) : "null");
}

OptionalText readTelemetry (const JsonObject& object)
{
    const OptionalText said = readText (object, "telemetry");
    const bool known = said.text == "on" || said.text == "errors" || said.text == "off";
    return known ? said : OptionalText ();
}

ConnectorMessage readStatus (const JsonObject& object)
{
    ConnectorMessage message;
    if (!readState (object, message.status.state)) {
        return message;
    }
    message.kind = ConnectorMessage::Kind::Status;
    message.status.personName = readText (object, "personName");
    message.status.organizationName = readText (object, "organizationName");
    message.status.projectName = readText (object, "projectName");
    message.status.message = readText (object, "message");
    message.status.reason = readText (object, "reason");
    message.status.telemetry = readTelemetry (object);
    return message;
}

ConnectorMessage readConfirm (const JsonObject& object)
{
    ConnectorMessage message;
    const OptionalText person = readText (object, "personName");
    const OptionalText organization = readText (object, "organizationName");
    if (person.text.empty () || organization.text.empty ()) {
        return message;
    }
    message.kind = ConnectorMessage::Kind::Confirm;
    message.personName = person.text;
    message.organizationName = organization.text;
    return message;
}

}

ConnectorMessage readConnectorLine (const std::string& line)
{
    JsonObject object;
    if (!parseJsonObject (line, object)) {
        return ConnectorMessage ();
    }
    const std::string type = readText (object, "type").text;
    if (type == "status") {
        return readStatus (object);
    }
    return type == "confirm" ? readConfirm (object) : ConnectorMessage ();
}

std::string statusLine (const ConnectorStatus& status)
{
    return "{\"type\":\"status\",\"state\":" + quoteJson (stateName (status.state)) +
        member ("personName", status.personName) + member ("organizationName", status.organizationName) +
        member ("projectName", status.projectName) + member ("message", status.message) + member ("reason", status.reason) +
        (status.telemetry.present ? member ("telemetry", status.telemetry) : std::string ()) +
        (status.openProject.present ? member ("openProject", status.openProject) : std::string ()) + "}";
}

bool isUsableCode (const std::string& code)
{
    return !code.empty () && code.size () <= LongestCode &&
        std::all_of (code.begin (), code.end (), [] (char c) { return c > 0x20 && c < 0x7F; });
}

std::string enrollLine (const std::string& code)
{
    return "{\"type\":\"enroll\",\"code\":" + quoteJson (code) + "}";
}

std::string confirmedLine (bool yes)
{
    return std::string ("{\"type\":\"confirmed\",\"yes\":") + (yes ? "true" : "false") + "}";
}

std::string quitLine ()
{
    return "{\"type\":\"quit\"}";
}

}
