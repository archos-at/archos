#include "check.hpp"
#include "heard.hpp"
#include "platform.hpp"

#include <windows.h>

using namespace workspace_panel;
using checks::Heard;

namespace {

bool isRunning (const std::string& processId)
{
    const HANDLE process = OpenProcess (SYNCHRONIZE, FALSE, static_cast<DWORD> (std::stoul (processId)));
    if (process == nullptr) {
        return false;
    }
    const bool running = WaitForSingleObject (process, 2000) == WAIT_TIMEOUT;
    CloseHandle (process);
    return running;
}

void talksBothWaysAndReportsTheExit ()
{
    Heard heard;
    const auto child = heard.start ({ "run", "--workspace", "https://app.example.com" });
    CHECK (child != nullptr);
    child->write ("crash");
    CHECK (heard.waitFor ([&heard] { return heard.exited; }));
    CHECK_EQUAL (heard.lines.size (), 4u);
    CHECK_EQUAL (heard.lines[2], "https://app.example.com");
    CHECK_EQUAL (heard.lines[3], "heard crash");
}

void noticesACrashWhenAGrandchildHoldsThePipe ()
{
    Heard heard;
    const auto child = heard.start ({ "leave-grandchild" });
    CHECK (heard.waitFor ([&heard] { return heard.exited; }));
    CHECK_EQUAL (heard.lines.size (), 1u);
    CHECK (!isRunning (heard.lines.at (0)));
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

void refusesWhatItCannotStart ()
{
    Heard heard;
    CHECK (ChildProcess::start ({ "C:\\missing\\none.exe", {} }, [] (std::string) {}, [] {}, "") == nullptr);
    CHECK (heard.start ({ "a\"b" }) == nullptr);
}

void runsTasksOnTheMainThreadInOrder ()
{
    const std::unique_ptr<MainThread> thread = MainThread::create ();
    std::string order;
    thread->postLater (50, [&order] {
        order += "c";
        PostQuitMessage (0);
    });
    thread->post ([&order, &thread] {
        order += "a";
        thread->post ([&order] { order += "b"; });
    });
    MSG message;
    while (GetMessageW (&message, nullptr, 0, 0) > 0) {
        DispatchMessageW (&message);
    }
    CHECK_EQUAL (order, "abc");
}

}

int main ()
{
    talksBothWaysAndReportsTheExit ();
    noticesACrashWhenAGrandchildHoldsThePipe ();
    closesQuicklyWithoutReportingAnExit ();
    refusesWhatItCannotStart ();
    runsTasksOnTheMainThreadInOrder ();
    CHECK (fileExists (pathInFolder (addOnFolder (), { FAKE_CONNECTOR })));
    CHECK (!fileExists (addOnFolder ()));
    CHECK (fileChangedAt (pathInFolder (addOnFolder (), { FAKE_CONNECTOR })) > 0);
    CHECK (fileChangedAt (pathInFolder (addOnFolder (), { "missing" })) == 0);
    return checks::report ("windows platform");
}
