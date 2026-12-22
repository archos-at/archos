#include "check.hpp"
#include "heard.hpp"
#include "module_folder.hpp"
#include "platform.hpp"

#include <cerrno>
#include <csignal>
#include <cstdio>
#include <fstream>
#include <thread>

#include <dirent.h>
#include <fcntl.h>
#include <sys/wait.h>
#include <unistd.h>

using namespace workspace_panel;
using checks::Heard;

namespace {

pid_t numberIn (const std::string& line)
{
    return static_cast<pid_t> (std::stol (line));
}

bool isRunning (pid_t process)
{
    return kill (process, 0) == 0 || errno == EPERM;
}

bool endsSoon (pid_t process)
{
    for (int round = 0; round < 250 && isRunning (process); ++round) {
        std::this_thread::sleep_for (std::chrono::milliseconds (20));
    }
    return !isRunning (process);
}

int openDescriptors ()
{
    int count = 0;
    DIR* const folder = opendir ("/dev/fd");
    while (folder != nullptr && readdir (folder) != nullptr) {
        ++count;
    }
    closedir (folder);
    return count;
}

void talksBothWaysAndReportsTheExit ()
{
    Heard heard;
    const auto child = heard.start ({ "run", "--workspace", "https://app.example.com", "a \"quoted\" one\\" });
    CHECK (child != nullptr);
    child->write ("crash");
    CHECK (heard.waitFor ([&heard] { return heard.exited; }));
    CHECK_EQUAL (heard.lines.size (), 5u);
    CHECK_EQUAL (heard.lines.at (2), "https://app.example.com");
    CHECK_EQUAL (heard.lines.at (3), "a \"quoted\" one\\");
    CHECK_EQUAL (heard.lines.at (4), "heard crash");
}

void deliversEveryLineBeforeTheExit ()
{
    Heard heard;
    const auto child = heard.start ({ "chatter" });
    CHECK (heard.waitFor ([&heard] { return heard.exited; }));
    CHECK_EQUAL (heard.lines.size (), 20000u);
    CHECK_EQUAL (heard.lines.back (), "19999");
}

void noticesACrashWhenAGrandchildHoldsThePipe ()
{
    Heard heard;
    const auto child = heard.start ({ "leave-grandchild" });
    CHECK (heard.waitFor ([&heard] { return heard.exited; }));
    CHECK_EQUAL (heard.lines.size (), 1u);
    CHECK (endsSoon (numberIn (heard.lines.at (0))));
}

void noticesACrashWhenTheHostCollectsItsChildren ()
{
    const auto before = std::signal (SIGCHLD, SIG_IGN);
    Heard heard;
    const auto child = heard.start ({ "leave-grandchild" });
    CHECK (heard.waitFor ([&heard] { return heard.exited; }));
    CHECK (endsSoon (numberIn (heard.lines.at (0))));
    std::signal (SIGCHLD, before);
}

void closesQuicklyWithoutReportingAnExit ()
{
    for (const char* const mode : { "deaf", "polite" }) {
        Heard heard;
        auto child = heard.start ({ mode });
        CHECK (heard.waitFor ([&heard] { return !heard.lines.empty (); }));
        const std::int64_t before = steadyMs ();
        child.reset ();
        CHECK (steadyMs () - before < 1500);
        CHECK (!heard.exited);
    }
}

void closesQuicklyWhenNobodyReadsWhatIsWaiting ()
{
    Heard heard;
    auto child = heard.start ({ "deaf" });
    CHECK (heard.waitFor ([&heard] { return !heard.lines.empty (); }));
    for (int number = 0; number < 300; ++number) {
        child->write (std::string (4000, 'x'));
    }
    const std::int64_t before = steadyMs ();
    child.reset ();
    CHECK (steadyMs () - before < 1500);
}

void survivesAConnectorThatClosedItsInput ()
{
    Heard heard;
    auto child = heard.start ({ "close-input" });
    CHECK (heard.waitFor ([&heard] { return !heard.lines.empty (); }));
    for (int number = 0; number < 300; ++number) {
        child->write ("anyone?");
    }
    std::this_thread::sleep_for (std::chrono::milliseconds (100));
    child.reset ();
    CHECK (!heard.exited);
}

void endsOneConnectorWhileALaterOneRuns ()
{
    Heard first;
    Heard second;
    auto early = first.start ({ "polite" });
    const auto late = second.start ({ "polite" });
    CHECK (first.waitFor ([&first] { return !first.lines.empty (); }));
    early.reset ();
    late->write ("still here");
    CHECK (second.waitFor ([&second] { return second.lines.size () == 2; }));
    CHECK (!second.exited);
}

void startsInItsFolderWithoutTheHostsSignals ()
{
    sigset_t all;
    sigset_t before;
    sigfillset (&all);
    std::signal (SIGPIPE, SIG_IGN);
    pthread_sigmask (SIG_SETMASK, &all, &before);
    Heard heard;
    const auto child = heard.start ({ "surroundings" });
    pthread_sigmask (SIG_SETMASK, &before, nullptr);
    std::signal (SIGPIPE, SIG_DFL);
    CHECK (heard.waitFor ([&heard] { return heard.exited; }));
    CHECK_EQUAL (heard.lines.size (), 3u);
    CHECK_EQUAL (heard.lines.at (0), addOnFolder ());
    CHECK_EQUAL (heard.lines.at (1), "open");
    CHECK_EQUAL (heard.lines.at (2), "default");
}

void refusesWhatItCannotStart ()
{
    CHECK (ChildProcess::start ({ "/missing/none", {} }, [] (std::string) {}, [] {}, "") == nullptr);
}

void leavesNoDescriptorsBehind ()
{
    const int before = openDescriptors ();
    for (int round = 0; round < 5; ++round) {
        Heard heard;
        const auto child = heard.start ({ "polite" });
        child->write ("crash");
        CHECK (heard.waitFor ([&heard] { return heard.exited; }));
        refusesWhatItCannotStart ();
    }
    CHECK_EQUAL (openDescriptors (), before);
}

// Plays the host that dies: starts a connector that ignores everything, says which processes run, and waits to be killed.
int runAsHost (bool sayFarewellFirst)
{
    Heard heard;
    auto child = heard.start ({ "deaf" });
    if (!heard.waitFor ([&heard] { return heard.lines.size () == 2; })) {
        return 1;
    }
    if (sayFarewellFirst) {
        child.reset ();
    }
    std::cout << heard.lines[0] << "\n" << heard.lines[1] << std::endl;
    pause ();
    return 0;
}

void connectorDiesWithAHostThatIsKilled (const std::string& self, const std::string& hostMode)
{
    int fromHost[2] = {};
    CHECK_EQUAL (pipe (fromHost), 0);
    const pid_t host = fork ();
    if (host == 0) {
        dup2 (fromHost[1], STDOUT_FILENO);
        execl (self.c_str (), self.c_str (), hostMode.c_str (), static_cast<char*> (nullptr));
        _exit (127);
    }
    close (fromHost[1]);
    FILE* const lines = fdopen (fromHost[0], "r");
    long connector = 0;
    long grandchild = 0;
    CHECK_EQUAL (std::fscanf (lines, "%ld %ld", &connector, &grandchild), 2);
    CHECK (connector > 0 && isRunning (static_cast<pid_t> (connector)));
    CHECK (grandchild > 0 && isRunning (static_cast<pid_t> (grandchild)));
    kill (host, SIGKILL);
    waitpid (host, nullptr, 0);
    if (connector > 0 && grandchild > 0) {
        CHECK (endsSoon (static_cast<pid_t> (connector)));
        CHECK (endsSoon (static_cast<pid_t> (grandchild)));
    }
    std::fclose (lines);
}

void readsSmallFiles ()
{
    const std::string path = pathInFolder (addOnFolder (), { "small.txt" });
    std::string contents;
    std::ofstream (path) << "Büro";
    CHECK (readSmallFile (path, contents));
    CHECK_EQUAL (contents, "Büro");
    std::ofstream (path) << std::string (64 * 1024 + 1, 'x');
    CHECK (!readSmallFile (path, contents));
    CHECK (!readSmallFile (addOnFolder (), contents));
    std::remove (path.c_str ());
    CHECK (!readSmallFile (path, contents));
    CHECK (fileExists (pathInFolder (addOnFolder (), { FAKE_CONNECTOR })));
    CHECK (!fileExists (addOnFolder ()));
    CHECK (fileChangedAt (pathInFolder (addOnFolder (), { FAKE_CONNECTOR })) > 0);
    CHECK (fileChangedAt (pathInFolder (addOnFolder (), { "missing" })) == 0);
}

void findsTheFolderTheBundleLiesIn ()
{
    CHECK_EQUAL (folderOfModule ("/Add-Ons/WorkspacePanel/Panel.bundle/Contents/MacOS/Panel"), "/Add-Ons/WorkspacePanel");
    CHECK_EQUAL (folderOfModule ("/usr/lib/panel.so"), "/usr/lib");
    CHECK_EQUAL (folderOfModule ("panel"), ".");
}

}

int main (int count, char** arguments)
{
    const std::string mode = count > 1 ? arguments[1] : "";
    if (mode == "host" || mode == "host-after-farewell") {
        return runAsHost (mode == "host-after-farewell");
    }
    talksBothWaysAndReportsTheExit ();
    deliversEveryLineBeforeTheExit ();
    noticesACrashWhenAGrandchildHoldsThePipe ();
    noticesACrashWhenTheHostCollectsItsChildren ();
    closesQuicklyWithoutReportingAnExit ();
    closesQuicklyWhenNobodyReadsWhatIsWaiting ();
    survivesAConnectorThatClosedItsInput ();
    endsOneConnectorWhileALaterOneRuns ();
    startsInItsFolderWithoutTheHostsSignals ();
    refusesWhatItCannotStart ();
    leavesNoDescriptorsBehind ();
    connectorDiesWithAHostThatIsKilled (arguments[0], "host");
    connectorDiesWithAHostThatIsKilled (arguments[0], "host-after-farewell");
    readsSmallFiles ();
    findsTheFolderTheBundleLiesIn ();
    return checks::report ("posix platform");
}
