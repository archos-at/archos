#include "page_watch.hpp"

#include "workspace_address.hpp"

namespace workspace_panel {

namespace {

bool isWebAddress (const std::string& address)
{
    return address.compare (0, 8, "https://") == 0 || address.compare (0, 7, "http://") == 0;
}

}

PageWatch::PageWatch (const std::string& origin) : origin (origin)
{
}

void PageWatch::opening ()
{
    state = State::Opening;
    sawFailure = false;
    current.clear ();
}

void PageWatch::addressChanged (const std::string& address)
{
    if (!isWebAddress (address)) {
        return;
    }
    current = address;
    if (state != State::Open) {
        state = State::Arrived;
        sawFailure = false;
    }
}

bool PageWatch::failedForGood (const std::string& address, bool aborted)
{
    if (aborted) {
        return false;
    }
    sawFailure = true;
    const bool isPage = address == current || (state != State::Open && isUnderOrigin (origin, address));
    if (isPage) {
        state = State::Failed;
        sawFailure = false;
    }
    return isPage;
}

bool PageWatch::finishedWithoutPage ()
{
    if (state == State::Arrived) {
        state = State::Open;
    }
    const bool nothingArrived = state == State::Opening && sawFailure;
    if (nothingArrived) {
        state = State::Failed;
        sawFailure = false;
    }
    return nothingArrived;
}

}
