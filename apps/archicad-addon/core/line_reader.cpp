#include "line_reader.hpp"

namespace workspace_panel {

std::vector<std::string> LineReader::append (const char* bytes, std::size_t count)
{
    std::vector<std::string> lines;
    for (std::size_t index = 0; index < count; ++index) {
        if (bytes[index] == '\n') {
            if (!partial.empty () && partial.back () == '\r') {
                partial.pop_back ();
            }
            if (!skipping && !partial.empty ()) {
                lines.push_back (partial);
            }
            partial.clear ();
            skipping = false;
        } else if (partial.size () >= LongestLine) {
            skipping = true;
        } else {
            partial += bytes[index];
        }
    }
    return lines;
}

}
