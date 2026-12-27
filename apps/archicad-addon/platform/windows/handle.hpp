#pragma once

#include <windows.h>

namespace workspace_panel {

class Handle {
public:
    Handle () = default;
    explicit Handle (HANDLE handle) : handle (handle) {}
    Handle (const Handle&) = delete;
    Handle& operator= (const Handle&) = delete;
    ~Handle () { close (); }

    HANDLE get () const { return handle; }
    HANDLE release ()
    {
        const HANDLE released = handle;
        handle = nullptr;
        return released;
    }
    explicit operator bool () const { return handle != nullptr && handle != INVALID_HANDLE_VALUE; }

    HANDLE* receive ()
    {
        close ();
        return &handle;
    }

    void close ()
    {
        if (*this) {
            CloseHandle (handle);
        }
        handle = nullptr;
    }

private:
    HANDLE handle = nullptr;
};

}
