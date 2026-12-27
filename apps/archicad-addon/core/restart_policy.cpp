#include "restart_policy.hpp"

namespace workspace_panel {

void RestartPolicy::started (std::int64_t nowMs)
{
    startedAtMs = nowMs;
}

bool RestartPolicy::delayAfterExit (std::int64_t nowMs, std::int64_t& delayMs)
{
    if (nowMs - startedAtMs >= StableRunMs) {
        restarts = 0;
    }
    if (restarts >= MostRestarts) {
        return false;
    }
    delayMs = FirstDelayMs << restarts;
    ++restarts;
    return true;
}

bool RestartPolicy::startsNewerAtOnce (std::int64_t nowMs)
{
    if (nowMs - startedAtMs >= StableRunMs) {
        newerStarts = 0;
    }
    if (newerStarts >= MostNewerStarts) {
        return false;
    }
    ++newerStarts;
    return true;
}

void RestartPolicy::reset ()
{
    restarts = 0;
    newerStarts = 0;
}

}
