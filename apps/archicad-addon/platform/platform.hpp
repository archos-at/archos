#pragma once

#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <vector>

namespace workspace_panel {

class ChildProcess {
public:
    struct Command {
        std::string program;
        std::vector<std::string> arguments;
    };

    virtual ~ChildProcess () = default;
    virtual void write (const std::string& line) = 0;

    static const int UnknownExit = -1;

    static std::unique_ptr<ChildProcess> start (
        const Command& command,
        std::function<void (std::string)> onLine,
        std::function<void (int)> onExit,
        const std::string& farewellLine);
};

class MainThread {
public:
    virtual ~MainThread () = default;
    virtual void post (std::function<void ()> task) = 0;
    virtual void postLater (std::int64_t delayMs, std::function<void ()> task) = 0;

    static std::unique_ptr<MainThread> create ();
};

class PointerShape {
public:
    virtual ~PointerShape () = default;
    virtual void keepOver (void* window) = 0;

    static std::unique_ptr<PointerShape> create ();
};

std::string addOnFolder ();
std::string pathInFolder (const std::string& folder, const std::vector<std::string>& names);
std::string connectorProgramName ();
bool fileExists (const std::string& path);
std::int64_t fileChangedAt (const std::string& path);
bool readSmallFile (const std::string& path, std::string& contents);
bool writeSmallFile (const std::string& path, const std::string& contents);
std::vector<std::string> foldersIn (const std::string& folder);
std::string connectorDataFolder ();
std::string utcNow ();
void openInSystemBrowser (const std::string& address);
bool canUseBluetooth ();
std::int64_t steadyMs ();

}
