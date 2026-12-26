#include "check.hpp"
#include "platform.hpp"

#include <CoreFoundation/CoreFoundation.h>

#include <thread>

using namespace workspace_panel;

namespace {

void runLoopFor (double seconds)
{
    const CFAbsoluteTime endsAt = CFAbsoluteTimeGetCurrent () + seconds;
    while (CFAbsoluteTimeGetCurrent () < endsAt) {
        CFRunLoopRunInMode (kCFRunLoopDefaultMode, 0.02, false);
    }
}

void runsPostedTasksOnTheMainThreadInOrder ()
{
    const std::unique_ptr<MainThread> thread = MainThread::create ();
    const std::thread::id here = std::this_thread::get_id ();
    std::string order;
    bool onMainThread = false;
    std::thread ([&] {
        thread->post ([&] {
            onMainThread = std::this_thread::get_id () == here;
            order += "a";
            thread->post ([&order] { order += "b"; });
        });
        thread->post ([&order] { order += "c"; });
    }).join ();
    runLoopFor (0.5);
    CHECK_EQUAL (order, "acb");
    CHECK (onMainThread);
}

void runsALaterTaskNoSoonerThanItsDelay ()
{
    const std::unique_ptr<MainThread> thread = MainThread::create ();
    const CFAbsoluteTime postedAt = CFAbsoluteTimeGetCurrent ();
    double ranAfter = -1;
    int runs = 0;
    thread->postLater (50, [&] {
        ranAfter = CFAbsoluteTimeGetCurrent () - postedAt;
        ++runs;
    });
    thread->post ([] {});
    runLoopFor (0.5);
    CHECK_EQUAL (runs, 1);
    CHECK (ranAfter >= 0.05);
}

void goesOnWhileATaskShowsADialog ()
{
    const std::unique_ptr<MainThread> thread = MainThread::create ();
    std::string order;
    thread->post ([&order] {
        order += "(";
        runLoopFor (0.3);
        order += ")";
    });
    thread->post ([&order] { order += "a"; });
    thread->postLater (50, [&order] { order += "b"; });
    runLoopFor (0.6);
    CHECK_EQUAL (order, "(ab)");
}

void runsNothingAfterItsEnd ()
{
    bool ran = false;
    {
        const std::unique_ptr<MainThread> thread = MainThread::create ();
        thread->post ([&ran] { ran = true; });
        thread->postLater (10, [&ran] { ran = true; });
    }
    runLoopFor (0.1);
    CHECK (!ran);
}

}

int main ()
{
    runsPostedTasksOnTheMainThreadInOrder ();
    runsALaterTaskNoSoonerThanItsDelay ();
    goesOnWhileATaskShowsADialog ();
    runsNothingAfterItsEnd ();
    return checks::report ("macos main thread");
}
