#pragma once

#include <string>

namespace workspace_panel {

class PageWatch {
public:
    explicit PageWatch (const std::string& origin);

    void opening ();
    void addressChanged (const std::string& address);
    bool failedForGood (const std::string& address, bool aborted);
    bool finishedWithoutPage ();
    bool needsReload () const;

    void answered ();
    bool fellSilent ();
    std::string addressAfterSilence ();

private:
    enum class State { Opening, Arrived, Open, Failed };

    std::string origin;
    std::string current;
    std::string revived;
    State state = State::Opening;
    bool sawFailure = false;
    bool hasAnswered = false;
    int unanswered = 0;
};

}
