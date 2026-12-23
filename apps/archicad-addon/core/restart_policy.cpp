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

void RestartPolicy::reset ()
{
    restarts = 0;
}

}
