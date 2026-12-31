#include "page_watch.hpp"

#include "workspace_address.hpp"

namespace workspace_panel {

namespace {

/* A page that opens a large plan answers nothing for a while, so a few silences are no death. */
const int SilencesOfADeadPage = 4;
const int SilencesWorthALook = 2;

bool isWebAddress (const std::string& address)
{
    return address.compare (0, 8, "https://") == 0 || address.compare (0, 7, "http://") == 0;
}

}

PageWatch::PageWatch (const std::string& origin) : origin (origin)
{
}

void PageWatch::opening (const std::string& address)
{
    asked = address;
    state = State::Opening;
    sawFailure = false;
    hasAnswered = false;
    unanswered = 0;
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
        if (address == current && isWorkspacePage (origin, address)) {
            asked = address;
        }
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

bool PageWatch::unserved ()
{
    if (state == State::Opening || state == State::Failed) {
        return false;
    }
    state = State::Failed;
    sawFailure = false;
    if (isWorkspacePage (origin, current)) {
        asked = current;
    }
    return true;
}

bool PageWatch::isElsewhere () const
{
    return !current.empty () && !isWorkspacePage (origin, current);
}

bool PageWatch::needsReload () const
{
    return state == State::Failed || unanswered >= SilencesWorthALook;
}

const std::string& PageWatch::addressAsked () const
{
    return asked;
}

void PageWatch::answered ()
{
    hasAnswered = true;
    unanswered = 0;
}

bool PageWatch::fellSilent ()
{
    if (!hasAnswered) {
        return false;
    }
    ++unanswered;
    return unanswered > SilencesOfADeadPage;
}

std::string PageWatch::addressToReopen ()
{
    if (state == State::Failed) {
        return asked;
    }
    const bool diedHereBefore = current == revived;
    revived = current;
    return diedHereBefore || !isWorkspacePage (origin, current) ? std::string () : current;
}

}
