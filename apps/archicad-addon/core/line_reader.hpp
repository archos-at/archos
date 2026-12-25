#pragma once

#include <cstddef>
#include <string>
#include <vector>

namespace workspace_panel {

class LineReader {
public:
    static const std::size_t LongestLine = 64 * 1024;

    std::vector<std::string> append (const char* bytes, std::size_t count);

private:
    std::string partial;
    bool skipping = false;
};

}
