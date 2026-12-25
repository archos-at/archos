#include "machine_telemetry.hpp"

#include "machine_policy.hpp"
#include "platform.hpp"

#include <cstdlib>

#if defined (__APPLE__)
#include <CoreFoundation/CoreFoundation.h>
#include <pwd.h>
#include <unistd.h>
#endif

namespace workspace_panel {

namespace {

#if defined (__APPLE__)

std::string loginName ()
{
    for (const char* const name : { "LOGNAME", "USER", "LNAME", "USERNAME" }) {
        const char* const said = std::getenv (name);
        if (said != nullptr && *said != '\0') {
            return said;
        }
    }
    const passwd* const entry = getpwuid (getuid ());
    return entry != nullptr && entry->pw_name != nullptr ? entry->pw_name : std::string ();
}

std::string telemetryIn (CFDictionaryRef preferences)
{
    const CFStringRef setting = CFStringCreateWithCString (kCFAllocatorDefault, TelemetrySetting, kCFStringEncodingUTF8);
    const void* const said = setting != nullptr ? CFDictionaryGetValue (preferences, setting) : nullptr;
    if (setting != nullptr) {
        CFRelease (setting);
    }
    char text[16] = {};
    const bool isText = said != nullptr && CFGetTypeID (said) == CFStringGetTypeID ();
    return isText && CFStringGetCString (static_cast<CFStringRef> (said), text, sizeof (text), kCFStringEncodingUTF8) ? text : std::string ();
}

PolicyPlace preferencesAt (const std::string& path)
{
    std::string contents;
    if (!fileExists (path)) {
        return PolicyPlace ();
    }
    if (!readSmallFile (path, contents)) {
        return unreadablePlace ();
    }
    const CFDataRef data = CFDataCreate (kCFAllocatorDefault, reinterpret_cast<const UInt8*> (contents.data ()), static_cast<CFIndex> (contents.size ()));
    const CFPropertyListRef read = data != nullptr ? CFPropertyListCreateWithData (kCFAllocatorDefault, data, kCFPropertyListImmutable, nullptr, nullptr) : nullptr;
    if (data != nullptr) {
        CFRelease (data);
    }
    if (read == nullptr) {
        return unreadablePlace ();
    }
    PolicyPlace place;
    if (CFGetTypeID (read) == CFDictionaryGetTypeID ()) {
        place.telemetry = telemetryIn (static_cast<CFDictionaryRef> (read));
    }
    CFRelease (read);
    return place;
}

std::vector<PolicyPlace> placesOfThisComputer ()
{
    return { preferencesAt (machinePreferences ()), preferencesAt (personPreferences (loginName ())) };
}

#else

std::vector<PolicyPlace> placesOfThisComputer ()
{
    return {};
}

#endif

}

std::string machineTelemetry ()
{
    const char* const written = std::getenv (WrittenPolicy);
    if (written == nullptr || *written == '\0') {
        return telemetryFrom (placesOfThisComputer ());
    }
    std::string contents;
    return telemetryFrom ({ readSmallFile (written, contents) ? writtenPlace (contents) : unreadablePlace () });
}

}
