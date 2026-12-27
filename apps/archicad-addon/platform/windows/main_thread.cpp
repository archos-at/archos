#include "platform.hpp"

#include <windows.h>

#include <deque>
#include <map>
#include <mutex>

namespace workspace_panel {

namespace {

const UINT RunTasks = WM_APP + 1;
const wchar_t* const WindowClass = L"WorkspacePanelMainThread";

HINSTANCE ownModule ()
{
    HMODULE module = nullptr;
    GetModuleHandleExW (GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
        reinterpret_cast<LPCWSTR> (&ownModule), &module);
    return module;
}

class WindowsMainThread final : public MainThread {
public:
    ~WindowsMainThread () override
    {
        if (window != nullptr) {
            SetWindowLongPtrW (window, GWLP_USERDATA, 0);
            DestroyWindow (window);
        }
        UnregisterClassW (WindowClass, ownModule ());
    }

    bool open ()
    {
        WNDCLASSW windowClass = {};
        windowClass.lpfnWndProc = receive;
        windowClass.hInstance = ownModule ();
        windowClass.lpszClassName = WindowClass;
        if (RegisterClassW (&windowClass) == 0) {
            return false;
        }
        window = CreateWindowExW (0, WindowClass, L"", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, ownModule (), nullptr);
        if (window == nullptr) {
            return false;
        }
        SetWindowLongPtrW (window, GWLP_USERDATA, reinterpret_cast<LONG_PTR> (this));
        return true;
    }

    void post (std::function<void ()> task) override
    {
        {
            const std::lock_guard<std::mutex> lock (mutex);
            tasks.push_back (std::move (task));
        }
        PostMessageW (window, RunTasks, 0, 0);
    }

    void postLater (std::int64_t delayMs, std::function<void ()> task) override
    {
        if (delayMs <= 0) {
            post (std::move (task));
            return;
        }
        const UINT_PTR id = ++lastTimer;
        timers[id] = std::move (task);
        SetTimer (window, id, static_cast<UINT> (delayMs), nullptr);
    }

private:
    HWND window = nullptr;
    std::mutex mutex;
    std::deque<std::function<void ()>> tasks;
    std::map<UINT_PTR, std::function<void ()>> timers;
    UINT_PTR lastTimer = 0;

    void runOneTask ()
    {
        std::function<void ()> task;
        {
            const std::lock_guard<std::mutex> lock (mutex);
            if (tasks.empty ()) {
                return;
            }
            task = std::move (tasks.front ());
            tasks.pop_front ();
        }
        task ();
    }

    void runTimer (UINT_PTR id)
    {
        KillTimer (window, id);
        const auto found = timers.find (id);
        if (found == timers.end ()) {
            return;
        }
        const std::function<void ()> task = std::move (found->second);
        timers.erase (found);
        task ();
    }

    static LRESULT CALLBACK receive (HWND window, UINT message, WPARAM first, LPARAM second)
    {
        WindowsMainThread* const self = reinterpret_cast<WindowsMainThread*> (GetWindowLongPtrW (window, GWLP_USERDATA));
        if (self != nullptr && message == RunTasks) {
            self->runOneTask ();
            return 0;
        }
        if (self != nullptr && message == WM_TIMER) {
            self->runTimer (first);
            return 0;
        }
        return DefWindowProcW (window, message, first, second);
    }
};

}

std::unique_ptr<MainThread> MainThread::create ()
{
    std::unique_ptr<WindowsMainThread> thread (new WindowsMainThread ());
    if (!thread->open ()) {
        return nullptr;
    }
    return thread;
}

}
