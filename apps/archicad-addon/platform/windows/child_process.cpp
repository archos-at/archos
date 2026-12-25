#include "platform.hpp"

#include "handle.hpp"
#include "line_reader.hpp"
#include "wide_text.hpp"

#include <windows.h>

#include <atomic>
#include <condition_variable>
#include <deque>
#include <mutex>
#include <thread>

namespace workspace_panel {

namespace {

const DWORD ExitGraceMs = 5000;
const DWORD FarewellMs = 200;
const DWORD CancelIntervalMs = 10;
const std::size_t MostWaitingLines = 256;

struct Pipes {
    Handle childInput;
    Handle toChild;
    Handle fromChild;
    Handle childOutput;
    Handle childErrors;

    bool open ()
    {
        SECURITY_ATTRIBUTES inheritable = { sizeof (SECURITY_ATTRIBUTES), nullptr, TRUE };
        if (!CreatePipe (childInput.receive (), toChild.receive (), &inheritable, 0) ||
            !CreatePipe (fromChild.receive (), childOutput.receive (), &inheritable, 0)) {
            return false;
        }
        *childErrors.receive () = CreateFileW (L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &inheritable, OPEN_EXISTING, 0, nullptr);
        return childErrors && SetHandleInformation (toChild.get (), HANDLE_FLAG_INHERIT, 0) &&
            SetHandleInformation (fromChild.get (), HANDLE_FLAG_INHERIT, 0);
    }
};

class StartAttributes {
public:
    StartAttributes (HANDLE job, const Pipes& pipes) : job (job)
    {
        inherited[0] = pipes.childInput.get ();
        inherited[1] = pipes.childOutput.get ();
        inherited[2] = pipes.childErrors.get ();
        SIZE_T size = 0;
        InitializeProcThreadAttributeList (nullptr, 2, 0, &size);
        storage.resize (size);
        ready = InitializeProcThreadAttributeList (get (), 2, 0, &size) != FALSE;
        complete = ready &&
            UpdateProcThreadAttribute (get (), 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, inherited, sizeof (inherited), nullptr, nullptr) &&
            UpdateProcThreadAttribute (get (), 0, PROC_THREAD_ATTRIBUTE_JOB_LIST, &this->job, sizeof (HANDLE), nullptr, nullptr);
    }
    StartAttributes (const StartAttributes&) = delete;
    StartAttributes& operator= (const StartAttributes&) = delete;

    ~StartAttributes ()
    {
        if (ready) {
            DeleteProcThreadAttributeList (get ());
        }
    }

    bool isComplete () const { return complete; }
    LPPROC_THREAD_ATTRIBUTE_LIST get () { return reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST> (storage.data ()); }

private:
    std::vector<unsigned char> storage;
    HANDLE inherited[3];
    HANDLE job;
    bool ready = false;
    bool complete = false;
};

bool createKillingJob (Handle& job)
{
    *job.receive () = CreateJobObjectW (nullptr, nullptr);
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = {};
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    return job && SetInformationJobObject (job.get (), JobObjectExtendedLimitInformation, &limits, sizeof (limits));
}

std::wstring commandLine (const ChildProcess::Command& command)
{
    std::wstring line = L"\"" + wideText (command.program) + L"\"";
    for (const std::string& argument : command.arguments) {
        line += L" \"" + wideText (argument) + L"\"";
    }
    return line;
}

bool needsEscaping (const ChildProcess::Command& command)
{
    for (const std::string& argument : command.arguments) {
        if (argument.find ('"') != std::string::npos || (!argument.empty () && argument.back () == '\\')) {
            return true;
        }
    }
    return false;
}

class WindowsChildProcess final : public ChildProcess {
public:
    WindowsChildProcess (std::function<void (std::string)> onLine, std::function<void (int)> onExit, const std::string& farewellLine) :
        onLine (std::move (onLine)), onExit (std::move (onExit)), farewellLine (farewellLine)
    {
    }

    ~WindowsChildProcess () override
    {
        if (!reader.joinable ()) {
            return;
        }
        write (farewellLine);
        {
            const std::lock_guard<std::mutex> lock (mutex);
            closing = true;
        }
        wake.notify_all ();
        joinUnblocking (writer, FarewellMs);
        stopping = true;
        SetEvent (stopEvent.get ());
        joinUnblocking (reader, 0);
        watcher.join ();
        if (WaitForSingleObject (process.get (), 0) == WAIT_TIMEOUT) {
            // Windows closes the job with Archicad, which ends a connector that ignored the farewell.
            job.release ();
        }
    }

    bool launch (const Command& command)
    {
        *stopEvent.receive () = CreateEventW (nullptr, TRUE, FALSE, nullptr);
        Pipes pipes;
        if (needsEscaping (command) || !stopEvent || !createKillingJob (job) || !pipes.open ()) {
            return false;
        }
        if (!create (command, pipes)) {
            return false;
        }
        *input.receive () = pipes.toChild.release ();
        *output.receive () = pipes.fromChild.release ();
        writer = std::thread ([this] { writeLines (); });
        reader = std::thread ([this] { readLines (); });
        watcher = std::thread ([this] { endJobWithProcess (); });
        return true;
    }

    void write (const std::string& line) override
    {
        {
            const std::lock_guard<std::mutex> lock (mutex);
            if (closing || waiting.size () >= MostWaitingLines) {
                return;
            }
            waiting.push_back (line + "\n");
        }
        wake.notify_all ();
    }

private:
    std::function<void (std::string)> onLine;
    std::function<void (int)> onExit;
    std::string farewellLine;
    Handle job;
    Handle process;
    Handle stopEvent;
    Handle input;
    Handle output;
    std::mutex mutex;
    std::condition_variable wake;
    std::deque<std::string> waiting;
    bool closing = false;
    std::atomic<bool> stopping { false };
    std::thread writer;
    std::thread reader;
    std::thread watcher;

    bool create (const Command& command, const Pipes& pipes)
    {
        StartAttributes attributes (job.get (), pipes);
        if (!attributes.isComplete ()) {
            return false;
        }
        STARTUPINFOEXW startup = {};
        startup.StartupInfo.cb = sizeof (startup);
        startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        startup.StartupInfo.hStdInput = pipes.childInput.get ();
        startup.StartupInfo.hStdOutput = pipes.childOutput.get ();
        startup.StartupInfo.hStdError = pipes.childErrors.get ();
        startup.lpAttributeList = attributes.get ();

        const std::wstring program = wideText (command.program);
        const std::wstring folder = program.substr (0, program.find_last_of (L'\\'));
        std::wstring line = commandLine (command);
        PROCESS_INFORMATION created = {};
        if (!CreateProcessW (program.c_str (), &line[0], nullptr, nullptr, TRUE, CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT,
                nullptr, folder.c_str (), &startup.StartupInfo, &created)) {
            return false;
        }
        CloseHandle (created.hThread);
        *process.receive () = created.hProcess;
        return true;
    }

    void writeLines ()
    {
        while (true) {
            std::string line;
            {
                std::unique_lock<std::mutex> lock (mutex);
                wake.wait (lock, [this] { return closing || !waiting.empty (); });
                if (waiting.empty ()) {
                    break;
                }
                line = waiting.front ();
                waiting.pop_front ();
            }
            DWORD written = 0;
            if (!WriteFile (input.get (), line.data (), static_cast<DWORD> (line.size ()), &written, nullptr)) {
                break;
            }
        }
        input.close ();
    }

    void readLines ()
    {
        LineReader lines;
        char bytes[4096];
        DWORD count = 0;
        while (!stopping && ReadFile (output.get (), bytes, sizeof (bytes), &count, nullptr) && count > 0) {
            for (const std::string& line : lines.append (bytes, count)) {
                onLine (line);
            }
        }
        const HANDLE either[] = { process.get (), stopEvent.get () };
        int code = UnknownExit;
        if (WaitForMultipleObjects (2, either, FALSE, ExitGraceMs) == WAIT_TIMEOUT) {
            TerminateJobObject (job.get (), 1);
        } else {
            DWORD exited = STILL_ACTIVE;
            code = GetExitCodeProcess (process.get (), &exited) && exited != STILL_ACTIVE ? static_cast<int> (exited) : UnknownExit;
        }
        if (!stopping) {
            onExit (code);
        }
    }

    void endJobWithProcess ()
    {
        const HANDLE either[] = { process.get (), stopEvent.get () };
        if (WaitForMultipleObjects (2, either, FALSE, INFINITE) == WAIT_OBJECT_0) {
            TerminateJobObject (job.get (), 1);
        }
    }

    static void joinUnblocking (std::thread& thread, DWORD patienceMs)
    {
        const HANDLE handle = thread.native_handle ();
        DWORD wait = patienceMs;
        while (WaitForSingleObject (handle, wait) == WAIT_TIMEOUT) {
            CancelSynchronousIo (handle);
            wait = CancelIntervalMs;
        }
        thread.join ();
    }
};

}

std::unique_ptr<ChildProcess> ChildProcess::start (
    const Command& command,
    std::function<void (std::string)> onLine,
    std::function<void (int)> onExit,
    const std::string& farewellLine)
{
    std::unique_ptr<WindowsChildProcess> child (new WindowsChildProcess (std::move (onLine), std::move (onExit), farewellLine));
    if (!child->launch (command)) {
        return nullptr;
    }
    return child;
}

}
