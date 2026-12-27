#include "machine_policy.hpp"

#include "json_object.hpp"

#include <algorithm>
#include <iterator>

namespace workspace_panel {

namespace {

const std::string ManagedPreferences = "/Library/Managed Preferences/";

}

std::string policyKey ()
{
    return std::string ("SOFTWARE\\Policies\\") + PRODUCT_NAME + "\\WorkspacePanel";
}

std::string machinePreferences ()
{
    return ManagedPreferences + PACKAGE_ID + ".plist";
}

std::string personPreferences (const std::string& user)
{
    return ManagedPreferences + user + "/" + PACKAGE_ID + ".plist";
}

bool isTelemetry (const std::string& said)
{
    return std::any_of (std::begin (TelemetryValues), std::end (TelemetryValues), [&said] (const char* value) { return said == value; });
}

PolicyPlace unreadablePlace ()
{
    PolicyPlace place;
    place.readable = false;
    return place;
}

PolicyPlace writtenPlace (const std::string& json)
{
    JsonObject object;
    if (!parseJsonObject (json, object)) {
        return unreadablePlace ();
    }
    PolicyPlace place;
    const auto said = object.find (TelemetrySetting);
    if (said != object.end () && said->second.kind == JsonValue::Kind::Text) {
        place.telemetry = said->second.text;
    }
    return place;
}

std::string telemetryFrom (const std::vector<PolicyPlace>& machineFirst)
{
    const bool allRead = std::all_of (machineFirst.begin (), machineFirst.end (), [] (const PolicyPlace& place) { return place.readable; });
    const auto decides = std::find_if (machineFirst.begin (), machineFirst.end (), [] (const PolicyPlace& place) { return isTelemetry (place.telemetry); });
    return allRead && decides != machineFirst.end () ? decides->telemetry : TelemetryDefault;
}

}
