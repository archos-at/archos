#include "platform.hpp"

namespace workspace_panel {

namespace {

class SystemPointerShape final : public PointerShape {
public:
    void keepOver (void*) override {}
};

}

std::unique_ptr<PointerShape> PointerShape::create ()
{
    return std::unique_ptr<PointerShape> (new SystemPointerShape ());
}

}
