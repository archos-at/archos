#include "platform.hpp"

#include <windows.h>

namespace workspace_panel {

namespace {

class WindowsPointerShape final : public PointerShape {
public:
    void keepOver (void* window) override
    {
        CURSORINFO now = {};
        now.cbSize = sizeof (now);
        if (!GetCursorInfo (&now) || now.flags != CURSOR_SHOWING || !isInside (static_cast<HWND> (window), now.ptScreenPos)) {
            shape = nullptr;
            return;
        }
        const bool rests = shape != nullptr && now.ptScreenPos.x == place.x && now.ptScreenPos.y == place.y;
        if (!rests) {
            shape = isBusy (now.hCursor) ? LoadCursorW (nullptr, IDC_ARROW) : now.hCursor;
            place = now.ptScreenPos;
        }
        if (now.hCursor != shape) {
            SetCursor (shape);
        }
    }

private:
    HCURSOR shape = nullptr;
    POINT place = {};

    static bool isInside (HWND window, POINT point)
    {
        const HWND under = WindowFromPoint (point);
        return window != nullptr && under != nullptr && (under == window || IsChild (window, under));
    }

    static bool isBusy (HCURSOR cursor)
    {
        return cursor == LoadCursorW (nullptr, IDC_WAIT) || cursor == LoadCursorW (nullptr, IDC_APPSTARTING);
    }
};

}

std::unique_ptr<PointerShape> PointerShape::create ()
{
    return std::unique_ptr<PointerShape> (new WindowsPointerShape ());
}

}
