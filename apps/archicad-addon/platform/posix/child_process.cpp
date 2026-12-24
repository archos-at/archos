#include "platform.hpp"

#include "descriptor.hpp"
#include "line_reader.hpp"
#include "process_group.hpp"

#include <algorithm>
#include <cerrno>
#include <csignal>
#include <deque>
#include <mutex>
#include <thread>

#include <poll.h>
#include <pthread.h>

namespace workspace_panel {

namespace {

const std::int64_t ExitGraceMs = 5000;
const std::int64_t KillGraceMs = 1000;
const std::int64_t FarewellMs = 200;
const int ExitCheckMs = 1000;
const int ExitWaitStepMs = 20;
const std::size_t MostWaitingLines = 256;

class PosixChildProcess final : public ChildProcess {
public:
    PosixChildProcess (std::function<void (std::string)> onLine, std::function<void (int)> onExit, const std::string& farewellLine) :
        onLine (std::move (onLine)), onExit (std::move (onExit)), farewellLine (farewellLine)
    {
    }

    ~PosixChildProcess () override
    {
        if (!exchange.joinable ()) {
            return;
        }
        write (farewellLine);
        {
            const std::lock_guard<std::mutex> lock (mutex);
            closing = true;
            closeAtMs = steadyMs () + FarewellMs;
        }
        wake ();
        exchange.join ();
    }

    bool launch (const Command& command)
    {
        Pipe toChild;
        Pipe fromChild;
        if (!toChild.open () || !fromChild.open () || !wakeUps.open () || !stopBlocking (toChild.writeEnd) || !stopBlocking (fromChild.readEnd) ||
            !stopBlocking (wakeUps.readEnd) || !stopBlocking (wakeUps.writeEnd) || !failInsteadOfSignalling (toChild.writeEnd)) {
            return false;
        }
        if (!group.start (command.program, command.arguments, toChild.readEnd, fromChild.writeEnd)) {
            return false;
        }
        input.take (toChild.writeEnd.release ());
        output.take (fromChild.readEnd.release ());
        startExchange ();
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
        wake ();
    }

private:
    std::function<void (std::string)> onLine;
    std::function<void (int)> onExit;
    std::string farewellLine;
    ProcessGroup group;
    Descriptor input;
    Descriptor output;
    Pipe wakeUps;
    LineReader lines;
    std::string sending;
    std::mutex mutex;
    std::deque<std::string> waiting;
    bool closing = false;
    std::int64_t closeAtMs = 0;
    std::thread exchange;

    // The thread blocks every signal: the host's handlers never run on it, and on Linux writing to a child that is gone is an error, not a SIGPIPE.
    void startExchange ()
    {
        sigset_t all;
        sigset_t before;
        sigfillset (&all);
        pthread_sigmask (SIG_SETMASK, &all, &before);
        exchange = std::thread ([this] { talk (); });
        pthread_sigmask (SIG_SETMASK, &before, nullptr);
    }

    void wake ()
    {
        const ssize_t ignored = ::write (wakeUps.writeEnd.get (), "", 1);
        static_cast<void> (ignored);
    }

    void talk ()
    {
        while (output) {
            takeNextLine ();
            if (mayLeave ()) {
                return;
            }
            const bool exited = group.hasExited ();
            if (exited) {
                group.kill ();
            }
            const bool heard = waitForChange (exited ? 0 : ExitCheckMs);
            if (heard) {
                readOnce ();
            } else if (exited) {
                output.close ();
            }
            sendOnce ();
        }
        if (waitForExit (ExitGraceMs)) {
            onExit (group.exitCode ());
        }
    }

    void takeNextLine ()
    {
        const std::lock_guard<std::mutex> lock (mutex);
        if (sending.empty () && !waiting.empty ()) {
            sending.swap (waiting.front ());
            waiting.pop_front ();
        }
    }

    bool isClosing ()
    {
        const std::lock_guard<std::mutex> lock (mutex);
        return closing;
    }

    bool mayLeave ()
    {
        const std::lock_guard<std::mutex> lock (mutex);
        return closing && (!input || sending.empty () || steadyMs () >= closeAtMs);
    }

    bool waitForChange (int patienceMs)
    {
        const bool sends = input && !sending.empty ();
        const int patience = sends && isClosing () ? std::min (patienceMs, ExitWaitStepMs) : patienceMs;
        pollfd watched[] = {
            { output.get (), POLLIN, 0 },
            { wakeUps.readEnd.get (), POLLIN, 0 },
            { sends ? input.get () : -1, POLLOUT, 0 },
        };
        if (poll (watched, 3, patience) <= 0) {
            return false;
        }
        char bytes[64];
        while (read (wakeUps.readEnd.get (), bytes, sizeof (bytes)) > 0) {
        }
        return watched[0].revents != 0;
    }

    void readOnce ()
    {
        char bytes[4096];
        const ssize_t count = read (output.get (), bytes, sizeof (bytes));
        if (count > 0) {
            for (const std::string& line : lines.append (bytes, static_cast<std::size_t> (count))) {
                onLine (line);
            }
        } else if (count == 0 || (errno != EAGAIN && errno != EINTR)) {
            output.close ();
        }
    }

    void sendOnce ()
    {
        if (!input || sending.empty ()) {
            return;
        }
        const ssize_t count = ::write (input.get (), sending.data (), sending.size ());
        if (count > 0) {
            sending.erase (0, static_cast<std::size_t> (count));
        } else if (count < 0 && errno != EAGAIN && errno != EINTR) {
            input.close ();
            sending.clear ();
        }
    }

    // False when the add-on closes meanwhile, which nobody is told about.
    bool waitForExit (std::int64_t patienceMs)
    {
        const std::int64_t killAtMs = steadyMs () + patienceMs;
        const std::int64_t giveUpAtMs = killAtMs + KillGraceMs;
        while (!group.collect ()) {
            if (isClosing ()) {
                return false;
            }
            const std::int64_t now = steadyMs ();
            if (now >= giveUpAtMs) {
                break;
            }
            if (now >= killAtMs) {
                group.kill ();
            }
            poll (nullptr, 0, ExitWaitStepMs);
        }
        return !isClosing ();
    }
};

}

std::unique_ptr<ChildProcess> ChildProcess::start (
    const Command& command,
    std::function<void (std::string)> onLine,
    std::function<void (int)> onExit,
    const std::string& farewellLine)
{
    std::unique_ptr<PosixChildProcess> child (new PosixChildProcess (std::move (onLine), std::move (onExit), farewellLine));
    if (!child->launch (command)) {
        return nullptr;
    }
    return child;
}

}
