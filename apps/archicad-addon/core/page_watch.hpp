#pragma once

#include <string>

namespace workspace_panel {

class PageWatch {
public:
    explicit PageWatch (const std::string& origin);

    void opening (const std::string& address);
    void addressChanged (const std::string& address);
    bool failedForGood (const std::string& address, bool aborted);
    bool finishedWithoutPage ();
    /* A proxy's error page arrives like any other page: only the page itself can tell. */
    bool unserved ();
    bool needsReload () const;
    bool isElsewhere () const;
    const std::string& addressAsked () const;

    void answered ();
    bool fellSilent ();
    /* Empty where only the start is left. */
    std::string addressToReopen ();

private:
    enum class State { Opening, Arrived, Open, Failed };

    std::string origin;
    std::string asked;
    std::string current;
    std::string revived;
    State state = State::Opening;
    bool sawFailure = false;
    bool hasAnswered = false;
    int unanswered = 0;
};

}
