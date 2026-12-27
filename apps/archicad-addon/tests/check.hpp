#pragma once

#include <iostream>
#include <string>

namespace checks {

inline int& failures ()
{
    static int count = 0;
    return count;
}

template <typename Actual, typename Expected>
void equal (const Actual& actual, const Expected& expected, const char* what, const char* file, int line)
{
    if (!(actual == expected)) {
        ++failures ();
        std::cerr << file << ":" << line << ": " << what << "\n  got      " << actual << "\n  expected " << expected << "\n";
    }
}

inline int report (const char* suite)
{
    std::cout << suite << ": " << (failures () == 0 ? "passed" : std::to_string (failures ()) + " failed") << std::endl;
    return failures () == 0 ? 0 : 1;
}

}

#define CHECK_EQUAL(actual, expected) checks::equal ((actual), (expected), #actual, __FILE__, __LINE__)
#define CHECK(condition) checks::equal (static_cast<bool> (condition), true, #condition, __FILE__, __LINE__)
