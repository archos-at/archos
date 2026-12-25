#pragma once

#include <cstdint>

namespace workspace_panel {

class RestartPolicy {
public:
    static const int MostRestarts = 5;
    static const std::int64_t FirstDelayMs = 1000;
    static const std::int64_t StableRunMs = 60 * 1000;
    static const int MostNewerStarts = 3;

    void started (std::int64_t nowMs);
    bool delayAfterExit (std::int64_t nowMs, std::int64_t& delayMs);
    bool startsNewerAtOnce (std::int64_t nowMs);
    void reset ();

private:
    int restarts = 0;
    int newerStarts = 0;
    std::int64_t startedAtMs = 0;
};

}
