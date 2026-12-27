#pragma once

#include <string>

namespace workspace_panel {

// The folder a library lies in, and for one inside a bundle the folder the bundle lies in.
std::string folderOfModule (const std::string& library);

}
