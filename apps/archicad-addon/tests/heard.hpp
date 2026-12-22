#pragma once

#include "platform.hpp"

#include <chrono>
#include <condition_variable>
#include <mutex>

namespace checks {

struct Heard {
    std::mutex mutex;
    std::condition_variable changed;
    std::vector<std::string> lines;
    bool exited = false;

    template <typename Condition>
    bool waitFor (Condition condition)
    {
        std::unique_lock<std::mutex> lock (mutex);
        return changed.wait_for (lock, std::chrono::seconds (10), condition);
    }

    std::unique_ptr<workspace_panel::ChildProcess> start (const std::vector<std::string>& arguments)
    {
        using namespace workspace_panel;
        return ChildProcess::start ({ pathInFolder (addOnFolder (), { FAKE_CONNECTOR }), arguments },
            [this] (std::string line) {
                const std::lock_guard<std::mutex> lock (mutex);
                lines.push_back (line);
                changed.notify_all ();
            },
            [this] {
                const std::lock_guard<std::mutex> lock (mutex);
                exited = true;
                changed.notify_all ();
            },
            "farewell");
    }
};

}
