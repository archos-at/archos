#include "check.hpp"
#include "greeting.hpp"

using namespace workspace_panel;
using Step = Greeting::Step;

namespace {

int looksUntilDone (Greeting& greeting, bool isOpen)
{
    int looks = 0;
    while (greeting.look (isOpen, false) != Step::Done) {
        ++looks;
    }
    return looks;
}

void opensAgainWhatArchicadClosedWhileItRestoredItsLayout ()
{
    Greeting greeting;
    CHECK (greeting.look (false, false) == Step::Open);
    CHECK (greeting.look (true, false) == Step::LookAgain);
    CHECK (greeting.look (false, false) == Step::Open);
    CHECK_EQUAL (looksUntilDone (greeting, true), 4);
}

void leavesItClosedWhenThePersonClosedIt ()
{
    Greeting greeting;
    CHECK (greeting.look (false, false) == Step::Open);
    CHECK (greeting.look (false, true) == Step::Done);
}

void givesUpWhereTheWindowNeverStays ()
{
    Greeting greeting;
    CHECK_EQUAL (looksUntilDone (greeting, false), 60);
}

}

int main ()
{
    opensAgainWhatArchicadClosedWhileItRestoredItsLayout ();
    leavesItClosedWhenThePersonClosedIt ();
    givesUpWhereTheWindowNeverStays ();
    return checks::report ("greeting");
}
