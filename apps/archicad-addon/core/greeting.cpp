#include "greeting.hpp"

namespace workspace_panel {

namespace {

const int LooksUntilItStays = 4;
const int LooksAtMost = 60;

}

Greeting::Step Greeting::look (bool isOpen, bool closedByPerson)
{
    if (closedByPerson || looksItStayed == LooksUntilItStays || looks == LooksAtMost) {
        return Step::Done;
    }
    ++looks;
    looksItStayed = isOpen ? looksItStayed + 1 : 0;
    return isOpen ? Step::LookAgain : Step::Open;
}

}
