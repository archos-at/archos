#pragma once

#include "devkit.hpp"

namespace workspace_panel {

enum class DockPlace { Left, Right, Floating };

bool dockBesidePlan (const GS::Guid& palette, DockPlace side, short width);

}
