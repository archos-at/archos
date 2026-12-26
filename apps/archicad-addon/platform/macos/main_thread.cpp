#include "platform.hpp"

#include <CoreFoundation/CoreFoundation.h>

#include <deque>
#include <map>
#include <mutex>

namespace workspace_panel {

namespace {

class RunLoopMainThread final : public MainThread {
public:
    ~RunLoopMainThread () override
    {
        for (const auto& timer : timers) {
            CFRunLoopTimerInvalidate (timer.first);
            CFRelease (timer.first);
        }
        if (source != nullptr) {
            CFRunLoopSourceInvalidate (source);
            CFRelease (source);
        }
    }

    bool open ()
    {
        CFRunLoopSourceContext context = {};
        context.info = this;
        context.perform = [] (void* self) { static_cast<RunLoopMainThread*> (self)->runOneTask (); };
        source = CFRunLoopSourceCreate (kCFAllocatorDefault, 0, &context);
        if (source == nullptr) {
            return false;
        }
        CFRunLoopAddSource (CFRunLoopGetMain (), source, kCFRunLoopCommonModes);
        return true;
    }

    void post (std::function<void ()> task) override
    {
        {
            const std::lock_guard<std::mutex> lock (mutex);
            tasks.push_back (std::move (task));
        }
        wake ();
    }

    void postLater (std::int64_t delayMs, std::function<void ()> task) override
    {
        if (delayMs <= 0) {
            post (std::move (task));
            return;
        }
        CFRunLoopTimerContext context = {};
        context.info = this;
        const CFAbsoluteTime dueAt = CFAbsoluteTimeGetCurrent () + static_cast<double> (delayMs) / 1000;
        const CFRunLoopTimerRef timer = CFRunLoopTimerCreate (kCFAllocatorDefault, dueAt, 0, 0, 0,
            [] (CFRunLoopTimerRef due, void* self) { static_cast<RunLoopMainThread*> (self)->runTimer (due); }, &context);
        if (timer == nullptr) {
            post (std::move (task));
            return;
        }
        timers[timer] = std::move (task);
        CFRunLoopAddTimer (CFRunLoopGetMain (), timer, kCFRunLoopCommonModes);
    }

private:
    CFRunLoopSourceRef source = nullptr;
    std::mutex mutex;
    std::deque<std::function<void ()>> tasks;
    std::map<CFRunLoopTimerRef, std::function<void ()>> timers;

    void wake ()
    {
        CFRunLoopSourceSignal (source);
        CFRunLoopWakeUp (CFRunLoopGetMain ());
    }

    // The next task is announced before this one runs: this one may open a dialog, whose own loop then runs the rest.
    void runOneTask ()
    {
        std::function<void ()> task;
        bool more = false;
        {
            const std::lock_guard<std::mutex> lock (mutex);
            if (tasks.empty ()) {
                return;
            }
            task = std::move (tasks.front ());
            tasks.pop_front ();
            more = !tasks.empty ();
        }
        if (more) {
            wake ();
        }
        task ();
    }

    void runTimer (CFRunLoopTimerRef timer)
    {
        const auto found = timers.find (timer);
        if (found == timers.end ()) {
            return;
        }
        const std::function<void ()> task = std::move (found->second);
        timers.erase (found);
        CFRelease (timer);
        task ();
    }
};

}

std::unique_ptr<MainThread> MainThread::create ()
{
    std::unique_ptr<RunLoopMainThread> thread (new RunLoopMainThread ());
    if (!thread->open ()) {
        return nullptr;
    }
    return thread;
}

}
