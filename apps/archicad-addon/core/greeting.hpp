#pragma once

namespace workspace_panel {

/** After an installation the window opens by itself. Archicad closes it once more while it restores its own layout, so somebody looks until it stays. */
class Greeting {
public:
    enum class Step { Open, LookAgain, Done };

    Step look (bool isOpen, bool closedByPerson);

private:
    int looks = 0;
    int looksItStayed = 0;
};

}
