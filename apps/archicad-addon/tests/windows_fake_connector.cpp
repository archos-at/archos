#include <windows.h>

#include <iostream>
#include <string>

int main (int count, char** arguments)
{
    const std::string mode = count > 1 ? arguments[1] : "";
    if (mode == "sleep") {
        Sleep (60000);
        return 0;
    }
    if (mode == "leave-grandchild") {
        STARTUPINFOA startup = {};
        startup.cb = sizeof (startup);
        PROCESS_INFORMATION created = {};
        std::string command = "\"" + std::string (arguments[0]) + "\" sleep";
        CreateProcessA (nullptr, &command[0], nullptr, nullptr, TRUE, 0, nullptr, nullptr, &startup, &created);
        std::cout << created.dwProcessId << std::endl;
        return 3;
    }
    if (mode == "deaf") {
        std::cout << GetCurrentProcessId () << std::endl;
        Sleep (60000);
        return 0;
    }
    std::string line;
    for (int index = 1; index < count; ++index) {
        std::cout << arguments[index] << std::endl;
    }
    while (std::getline (std::cin, line)) {
        std::cout << "heard " << line << std::endl;
        if (line == "crash") {
            return 7;
        }
    }
    return 0;
}
