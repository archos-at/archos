#include "process_group.hpp"

#include <cerrno>
#include <csignal>

#include <spawn.h>
#include <sys/wait.h>

#if defined (__APPLE__)
#include <crt_externs.h>
#else
extern char** environ;
#endif

namespace workspace_panel {

namespace {

const char* const Shell = "/bin/sh";
const char* const KillWhenInputEnds = "read -r _; kill -KILL \"-$1\"";

char** environment ()
{
#if defined (__APPLE__)
    return *_NSGetEnviron ();
#else
    return environ;
#endif
}

class StartActions {
public:
    StartActions () { ready = posix_spawn_file_actions_init (&actions) == 0; }
    StartActions (const StartActions&) = delete;
    StartActions& operator= (const StartActions&) = delete;
    ~StartActions ()
    {
        if (ready) {
            posix_spawn_file_actions_destroy (&actions);
        }
    }

    bool fill (const Descriptor& input, const Descriptor* output, const std::string& folder)
    {
        return ready && posix_spawn_file_actions_adddup2 (&actions, input.get (), STDIN_FILENO) == 0 &&
            (output != nullptr ? posix_spawn_file_actions_adddup2 (&actions, output->get (), STDOUT_FILENO)
                               : posix_spawn_file_actions_addopen (&actions, STDOUT_FILENO, "/dev/null", O_WRONLY, 0)) == 0 &&
            posix_spawn_file_actions_addopen (&actions, STDERR_FILENO, "/dev/null", O_WRONLY, 0) == 0 &&
            posix_spawn_file_actions_addchdir_np (&actions, folder.c_str ()) == 0;
    }

    const posix_spawn_file_actions_t* get () const { return &actions; }

private:
    posix_spawn_file_actions_t actions;
    bool ready = false;
};

class StartAttributes {
public:
    StartAttributes () { ready = posix_spawnattr_init (&attributes) == 0; }
    StartAttributes (const StartAttributes&) = delete;
    StartAttributes& operator= (const StartAttributes&) = delete;
    ~StartAttributes ()
    {
        if (ready) {
            posix_spawnattr_destroy (&attributes);
        }
    }

    bool fill ()
    {
        sigset_t none;
        sigset_t defaults;
        sigemptyset (&none);
        sigfillset (&defaults);
        sigdelset (&defaults, SIGKILL);
        sigdelset (&defaults, SIGSTOP);
        int flags = POSIX_SPAWN_SETPGROUP | POSIX_SPAWN_SETSIGMASK | POSIX_SPAWN_SETSIGDEF;
#if defined (POSIX_SPAWN_CLOEXEC_DEFAULT)
        flags |= POSIX_SPAWN_CLOEXEC_DEFAULT;
#endif
        return ready && posix_spawnattr_setpgroup (&attributes, 0) == 0 && posix_spawnattr_setsigmask (&attributes, &none) == 0 &&
            posix_spawnattr_setsigdefault (&attributes, &defaults) == 0 && posix_spawnattr_setflags (&attributes, static_cast<short> (flags)) == 0;
    }

    const posix_spawnattr_t* get () const { return &attributes; }

private:
    posix_spawnattr_t attributes;
    bool ready = false;
};

pid_t spawn (const std::string& program, const std::vector<std::string>& arguments, const Descriptor& input, const Descriptor* output,
    const std::string& folder)
{
    StartActions actions;
    StartAttributes attributes;
    if (!actions.fill (input, output, folder) || !attributes.fill ()) {
        return -1;
    }
    std::vector<char*> line;
    line.push_back (const_cast<char*> (program.c_str ()));
    for (const std::string& argument : arguments) {
        line.push_back (const_cast<char*> (argument.c_str ()));
    }
    line.push_back (nullptr);
    pid_t started = -1;
    return posix_spawn (&started, program.c_str (), actions.get (), attributes.get (), line.data (), environment ()) == 0 ? started : -1;
}

void waitFor (pid_t process)
{
    while (waitpid (process, nullptr, 0) < 0 && errno == EINTR) {
    }
}

}

ProcessGroup::~ProcessGroup ()
{
    if (leader > 0 && !(hasExited () && collect ())) {
        // The guard keeps the other end, and kills a child that ignored the farewell when this process ends.
        lifeline.release ();
    }
}

bool ProcessGroup::start (const std::string& program, const std::vector<std::string>& arguments, const Descriptor& input, const Descriptor& output)
{
    leader = spawn (program, arguments, input, &output, program.substr (0, program.find_last_of ('/') + 1));
    if (leader < 0) {
        return false;
    }
    if (!startGuard ()) {
        ::kill (-leader, SIGKILL);
        waitFor (leader);
        leader = -1;
        return false;
    }
    return true;
}

bool ProcessGroup::startGuard ()
{
    Pipe pipe;
    if (!pipe.open ()) {
        return false;
    }
    guard = spawn (Shell, { "-c", KillWhenInputEnds, Shell, std::to_string (leader) }, pipe.readEnd, nullptr, "/");
    lifeline.take (pipe.writeEnd.release ());
    return guard > 0;
}

// The exited child is left uncollected here, so that nothing else gets its number while the group is killed.
bool ProcessGroup::hasExited ()
{
    siginfo_t info = {};
    if (waitid (P_PID, static_cast<id_t> (leader), &info, WEXITED | WNOHANG | WNOWAIT) != 0) {
        return errno == ECHILD;
    }
    if (info.si_code == CLD_EXITED) {
        code = info.si_status;
    }
    return info.si_code == CLD_EXITED || info.si_code == CLD_KILLED || info.si_code == CLD_DUMPED;
}

void ProcessGroup::kill ()
{
    ::kill (-leader, SIGKILL);
}

bool ProcessGroup::collect ()
{
    if (!hasExited ()) {
        return false;
    }
    kill ();
    ::kill (guard, SIGKILL);
    waitFor (guard);
    waitFor (leader);
    leader = -1;
    guard = -1;
    lifeline.close ();
    return true;
}

}
