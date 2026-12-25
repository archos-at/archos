#include "check.hpp"
#include "machine_policy.hpp"
#include "machine_telemetry.hpp"
#include "policy_contract.hpp"
#include "texts.hpp"

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <string>
#include <vector>

#if defined (_WIN32)
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#endif

using namespace workspace_panel;

namespace {

const char* const Written = "policy_test.json";

template <typename Value, std::size_t Count>
std::size_t countOf (Value (&)[Count])
{
    return Count;
}

std::string packageId ()
{
    std::string rest = contract::productDomain;
    std::string reversed;
    for (std::size_t dot = rest.rfind ('.'); dot != std::string::npos; dot = rest.rfind ('.')) {
        reversed += rest.substr (dot + 1) + ".";
        rest.erase (dot);
    }
    return reversed + rest + ".workspace-panel";
}

PolicyPlace saying (const std::string& telemetry)
{
    PolicyPlace place;
    place.telemetry = telemetry;
    return place;
}

void setWrittenPolicy (const char* path)
{
#if defined (_WIN32)
    SetEnvironmentVariableA (WrittenPolicy, path);
#else
    if (path != nullptr) {
        setenv (WrittenPolicy, path, 1);
    } else {
        unsetenv (WrittenPolicy);
    }
#endif
}

void write (const std::string& contents)
{
    std::ofstream file (Written, std::ios::binary | std::ios::trunc);
    file << contents;
}

void readsWhereAndWhatTheContractSays ()
{
    CHECK_EQUAL ("HKEY_LOCAL_MACHINE\\" + policyKey (), fillIn (contract::windowsMachine, "{productName}", contract::productName));
    CHECK_EQUAL ("HKEY_CURRENT_USER\\" + policyKey (), fillIn (contract::windowsPerson, "{productName}", contract::productName));
    CHECK_EQUAL (machinePreferences (), fillIn (contract::macosMachine, "{packageId}", packageId ()));
    CHECK_EQUAL (personPreferences ("anna"), fillIn (fillIn (contract::macosPerson, "{user}", "anna"), "{packageId}", packageId ()));
    CHECK_EQUAL (std::string (TelemetryDefault), contract::telemetryDefault);
    CHECK_EQUAL (countOf (TelemetryValues), countOf (contract::telemetryValues));
    for (std::size_t index = 0; index < countOf (contract::telemetryValues); ++index) {
        CHECK_EQUAL (std::string (TelemetryValues[index]), contract::telemetryValues[index]);
    }
}

void decidesLikeTheConnector ()
{
    CHECK_EQUAL (telemetryFrom ({}), TelemetryDefault);
    CHECK_EQUAL (telemetryFrom ({ PolicyPlace (), PolicyPlace () }), TelemetryDefault);
    CHECK_EQUAL (telemetryFrom ({ saying ("off"), saying ("on") }), "off");
    CHECK_EQUAL (telemetryFrom ({ PolicyPlace (), saying ("errors") }), "errors");
    CHECK_EQUAL (telemetryFrom ({ saying ("maybe"), saying ("off") }), "off");
    CHECK_EQUAL (telemetryFrom ({ saying ("Off") }), TelemetryDefault);
    CHECK_EQUAL (telemetryFrom ({ saying ("off"), unreadablePlace () }), TelemetryDefault);
    CHECK_EQUAL (telemetryFrom ({ unreadablePlace (), saying ("off") }), TelemetryDefault);
}

void readsAWrittenPolicyAsTheConnectorDoes ()
{
    CHECK_EQUAL (writtenPlace ("{\"Updates\":\"notify\",\"Telemetry\":\"off\"}").telemetry, "off");
    CHECK (writtenPlace ("{\"Telemetry\":1}").readable);
    CHECK_EQUAL (writtenPlace ("{\"Telemetry\":1}").telemetry, "");
    CHECK (!writtenPlace ("{not json").readable);
    CHECK (!writtenPlace ("[\"Telemetry\"]").readable);

    setWrittenPolicy (Written);
    write ("{\"Telemetry\":\"errors\"}");
    CHECK_EQUAL (machineTelemetry (), "errors");
    write ("{not json");
    CHECK_EQUAL (machineTelemetry (), TelemetryDefault);
    std::remove (Written);
    CHECK_EQUAL (machineTelemetry (), TelemetryDefault);
    setWrittenPolicy (nullptr);
#if defined (__linux__)
    CHECK_EQUAL (machineTelemetry (), TelemetryDefault);
#endif
}

#if defined (_WIN32)

void readsThePersonsPolicyWhereTheMachineSaysNothing ()
{
    const std::string key = policyKey ();
    HKEY found = nullptr;
    if (RegOpenKeyExA (HKEY_LOCAL_MACHINE, key.c_str (), 0, KEY_READ, &found) == ERROR_SUCCESS) {
        RegCloseKey (found);
        return;
    }
    DWORD made = 0;
    if (RegCreateKeyExA (HKEY_CURRENT_USER, key.c_str (), 0, nullptr, 0, KEY_SET_VALUE, nullptr, &found, &made) != ERROR_SUCCESS) {
        return;
    }
    const bool set = RegSetValueExA (found, TelemetrySetting, 0, REG_SZ, reinterpret_cast<const BYTE*> ("errors"), 7) == ERROR_SUCCESS;
    const std::string read = machineTelemetry ();
    RegDeleteValueA (found, TelemetrySetting);
    RegCloseKey (found);
    if (made == REG_CREATED_NEW_KEY) {
        RegDeleteKeyA (HKEY_CURRENT_USER, key.c_str ());
    }
    CHECK (!set || read == "errors");
}

#endif

}

int main ()
{
    readsWhereAndWhatTheContractSays ();
    decidesLikeTheConnector ();
    readsAWrittenPolicyAsTheConnectorDoes ();
#if defined (_WIN32)
    readsThePersonsPolicyWhereTheMachineSaysNothing ();
#endif
    return checks::report ("policy_test");
}
