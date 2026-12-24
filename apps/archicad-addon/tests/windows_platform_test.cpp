#include "check.hpp"
#include "heard.hpp"
#include "platform.hpp"
#include "staged_check.hpp"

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
    CHECK_EQUAL (heard.exitCode, 7);
}

void noticesACrashWhenAGrandchildHoldsThePipe ()
{
    Heard heard;
    const auto child = heard.start ({ "leave-grandchild" });
    CHECK (heard.waitFor ([&heard] { return heard.exited; }));
    CHECK_EQUAL (heard.lines.size (), 1u);
    CHECK_EQUAL (heard.exitCode, 3);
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
    CHECK (ChildProcess::start ({ "C:\\missing\\none.exe", {} }, [] (std::string) {}, [] (int) {}, "") == nullptr);
    CHECK (heard.start ({ "a\"b" }) == nullptr);
}

void choosesAStagedConnectorInAFolder ()
{
    const std::string root = pathInFolder (addOnFolder (), { "staged-" + std::to_string (GetCurrentProcessId ()) });
    CreateDirectoryA (root.c_str (), nullptr);
    checks::choosesTheNewestHealthyConnector (root, [] (const std::string& folder) { CreateDirectoryA (folder.c_str (), nullptr); });
    checks::replacesASmallFileWhole (root);
}

void findsTheConnectorDataFolder ()
{
    SetEnvironmentVariableA ("CAD_CONNECTOR_HOME", "D:\\Daten\\Connector");
    CHECK_EQUAL (connectorDataFolder (), "D:\\Daten\\Connector");
    SetEnvironmentVariableA ("CAD_CONNECTOR_HOME", nullptr);
    char local[MAX_PATH] = {};
    GetEnvironmentVariableA ("LOCALAPPDATA", local, MAX_PATH);
    CHECK_EQUAL (connectorDataFolder (), std::string (local) + "\\" + ProductName + "\\Connector");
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

void keepsThePointerItHadOverItsOwnWindow ()
{
    const HWND window = CreateWindowExW (WS_EX_TOPMOST | WS_EX_TOOLWINDOW, L"STATIC", L"", WS_POPUP | WS_VISIBLE, 0, 0, 200, 200, nullptr, nullptr, nullptr, nullptr);
    CURSORINFO shown = {};
    shown.cbSize = sizeof (shown);
    if (window == nullptr || !SetCursorPos (100, 100) || !GetCursorInfo (&shown) || shown.flags != CURSOR_SHOWING || WindowFromPoint (shown.ptScreenPos) != window) {
        DestroyWindow (window);
        return;
    }
    const HCURSOR hand = LoadCursor (nullptr, IDC_HAND);
    const HCURSOR busy = LoadCursor (nullptr, IDC_WAIT);
    const std::unique_ptr<PointerShape> pointer = PointerShape::create ();
    SetCursor (hand);
    pointer->keepOver (window);
    SetCursor (busy);
    pointer->keepOver (window);
    CHECK (GetCursor () == hand);
    pointer->keepOver (GetDesktopWindow ());
    SetCursor (busy);
    pointer->keepOver (window);
    CHECK (GetCursor () == LoadCursor (nullptr, IDC_ARROW));
    pointer->keepOver (nullptr);
    SetCursor (busy);
    pointer->keepOver (nullptr);
    CHECK (GetCursor () == busy);
    DestroyWindow (window);
}

}

int main ()
{
    talksBothWaysAndReportsTheExit ();
    noticesACrashWhenAGrandchildHoldsThePipe ();
    closesQuicklyWithoutReportingAnExit ();
    refusesWhatItCannotStart ();
    runsTasksOnTheMainThreadInOrder ();
    keepsThePointerItHadOverItsOwnWindow ();
    choosesAStagedConnectorInAFolder ();
    findsTheConnectorDataFolder ();
    CHECK (fileExists (pathInFolder (addOnFolder (), { FAKE_CONNECTOR })));
    CHECK (!fileExists (addOnFolder ()));
    CHECK (fileChangedAt (pathInFolder (addOnFolder (), { FAKE_CONNECTOR })) > 0);
    CHECK (fileChangedAt (pathInFolder (addOnFolder (), { "missing" })) == 0);
    return checks::report ("windows platform");
}
