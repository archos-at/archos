#pragma once

#include "descriptor.hpp"

#include <string>
#include <vector>

#include <sys/types.h>

namespace workspace_panel {

// A child in a process group of its own. The group is killed when the child ends, and when this process ends however it ends.
class ProcessGroup {
public:
    ProcessGroup () = default;
    ProcessGroup (const ProcessGroup&) = delete;
    ProcessGroup& operator= (const ProcessGroup&) = delete;
    ~ProcessGroup ();

    bool start (const std::string& program, const std::vector<std::string>& arguments, const Descriptor& input, const Descriptor& output);
    bool hasExited ();
    void kill ();
    bool collect ();
    int exitCode () const { return code; }

private:
    pid_t leader = -1;
    int code = -1;
    pid_t guard = -1;
    Descriptor lifeline;

    bool startGuard ();
};

}
