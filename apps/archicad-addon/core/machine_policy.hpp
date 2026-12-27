#pragma once

#include <string>
#include <vector>

namespace workspace_panel {

struct PolicyPlace {
    bool readable = true;
    std::string telemetry;
};

const char* const TelemetrySetting = "Telemetry";
const char* const TelemetryValues[] = { "on", "errors", "off" };
const char* const TelemetryDefault = "on";
const char* const WrittenPolicy = "CAD_CONNECTOR_POLICY";

std::string policyKey ();
std::string machinePreferences ();
std::string personPreferences (const std::string& user);

bool isTelemetry (const std::string& said);
PolicyPlace unreadablePlace ();
PolicyPlace writtenPlace (const std::string& json);
std::string telemetryFrom (const std::vector<PolicyPlace>& machineFirst);

}
