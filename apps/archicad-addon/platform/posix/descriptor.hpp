#pragma once

#include <fcntl.h>
#include <unistd.h>

namespace workspace_panel {

class Descriptor {
public:
    Descriptor () = default;
    explicit Descriptor (int number) : number (number) {}
    Descriptor (const Descriptor&) = delete;
    Descriptor& operator= (const Descriptor&) = delete;
    ~Descriptor () { close (); }

    int get () const { return number; }
    explicit operator bool () const { return number >= 0; }

    int release ()
    {
        const int released = number;
        number = -1;
        return released;
    }

    void take (int given)
    {
        close ();
        number = given;
    }

    void close ()
    {
        if (number >= 0) {
            ::close (number);
        }
        number = -1;
    }

private:
    int number = -1;
};

struct Pipe {
    Descriptor readEnd;
    Descriptor writeEnd;

    bool open ()
    {
        int ends[2] = { -1, -1 };
        if (pipe (ends) != 0) {
            return false;
        }
        const Descriptor first (ends[0]);
        const Descriptor second (ends[1]);
        readEnd.take (fcntl (first.get (), F_DUPFD_CLOEXEC, STDERR_FILENO + 1));
        writeEnd.take (fcntl (second.get (), F_DUPFD_CLOEXEC, STDERR_FILENO + 1));
        return readEnd && writeEnd;
    }
};

inline bool stopBlocking (const Descriptor& descriptor)
{
    const int flags = fcntl (descriptor.get (), F_GETFL);
    return flags >= 0 && fcntl (descriptor.get (), F_SETFL, flags | O_NONBLOCK) == 0;
}

// macOS sends SIGPIPE to the whole process, where a thread that blocks it does not keep it from the host.
inline bool failInsteadOfSignalling (const Descriptor& descriptor)
{
#ifdef F_SETNOSIGPIPE
    return fcntl (descriptor.get (), F_SETNOSIGPIPE, 1) == 0;
#else
    return static_cast<bool> (descriptor);
#endif
}

}
