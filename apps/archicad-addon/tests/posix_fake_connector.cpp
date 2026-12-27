#include <chrono>
#include <csignal>
#include <iostream>
#include <string>
#include <thread>

#include <unistd.h>

namespace {

void sleepForAMinute ()
{
    std::this_thread::sleep_for (std::chrono::minutes (1));
}

pid_t startGrandchild ()
{
    const pid_t grandchild = fork ();
    if (grandchild == 0) {
        sleepForAMinute ();
        _exit (0);
    }
    return grandchild;
}

}

int main (int count, char** arguments)
{
    const std::string mode = count > 1 ? arguments[1] : "";
    if (mode == "leave-grandchild") {
        std::cout << startGrandchild () << std::endl;
        return 3;
    }
    if (mode == "deaf") {
        std::cout << getpid () << std::endl;
        std::cout << startGrandchild () << std::endl;
        sleepForAMinute ();
        return 0;
    }
    if (mode == "close-input") {
        close (STDIN_FILENO);
        std::cout << "closed" << std::endl;
        sleepForAMinute ();
        return 0;
    }
    if (mode == "chatter") {
        for (int number = 0; number < 20000; ++number) {
            std::cout << number << "\n";
        }
        return 0;
    }
    if (mode == "surroundings") {
        char folder[4096] = {};
        sigset_t blocked;
        sigprocmask (SIG_SETMASK, nullptr, &blocked);
        std::cout << (getcwd (folder, sizeof (folder)) != nullptr ? folder : "") << "\n"
                  << (sigismember (&blocked, SIGTERM) != 0 ? "blocked" : "open") << "\n"
                  << (std::signal (SIGPIPE, SIG_DFL) == SIG_DFL ? "default" : "changed") << std::endl;
        return 0;
    }
    for (int index = 1; index < count; ++index) {
        std::cout << arguments[index] << std::endl;
    }
    std::string line;
    while (std::getline (std::cin, line)) {
        std::cout << "heard " << line << std::endl;
        if (line == "crash") {
            return 7;
        }
    }
    return 0;
}
