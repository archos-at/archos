#include "check.hpp"
#include "page_watch.hpp"

using namespace workspace_panel;

namespace {

const std::string Origin = "https://app.example.com";

void noticesAWorkspaceThatCannotBeReached ()
{
    PageWatch page (Origin);
    page.opening ();
    CHECK (page.failedForGood (Origin + "/", false));
    CHECK (page.needsReload ());
    CHECK (!page.finishedWithoutPage ());
    page.opening ();
    CHECK (!page.needsReload ());
}

void noticesASignInPageThatCannotBeReached ()
{
    PageWatch page (Origin);
    page.opening ();
    CHECK (!page.failedForGood ("https://login.example.org/authorize", false));
    CHECK (page.finishedWithoutPage ());
    CHECK (page.needsReload ());
}

void keepsAnOpenPageWhenAFrameFails ()
{
    PageWatch page (Origin);
    page.opening ();
    page.addressChanged (Origin + "/projects");
    CHECK (!page.finishedWithoutPage ());
    CHECK (!page.failedForGood ("https://frame.example.org/", false));
    CHECK (!page.failedForGood (Origin + "/embedded", false));
    CHECK (!page.finishedWithoutPage ());
    CHECK (page.failedForGood (Origin + "/projects", false));
}

void retriesFromTheMessagePage ()
{
    PageWatch page (Origin);
    page.opening ();
    page.failedForGood (Origin + "/", false);
    page.addressChanged ("data:text/html,x");
    CHECK (page.needsReload ());
    CHECK (page.failedForGood (Origin + "/", false));
    page.addressChanged (Origin + "/");
    CHECK (!page.finishedWithoutPage ());
    CHECK (!page.needsReload ());
}

void reopensAPageThatDiedWhereItWas ()
{
    PageWatch page (Origin);
    page.opening ();
    page.addressChanged (Origin + "/projects/1/documents");
    page.finishedWithoutPage ();
    page.answered ();
    for (int question = 0; question < 4; ++question) {
        CHECK (!page.fellSilent ());
    }
    CHECK (page.needsReload ());
    CHECK (page.fellSilent ());
    CHECK (page.addressAfterSilence () == Origin + "/projects/1/documents");
    page.opening ();
    CHECK (!page.needsReload ());
}

void opensTheStartWhenAPageDiesTwice ()
{
    PageWatch page (Origin);
    page.addressChanged (Origin + "/projects");
    CHECK (page.addressAfterSilence () == Origin + "/projects");
    page.opening ();
    page.addressChanged (Origin + "/projects");
    CHECK (page.addressAfterSilence ().empty ());
}

void neverReopensAForeignPage ()
{
    PageWatch page (Origin);
    page.addressChanged ("https://login.example.org/authorize");
    CHECK (page.addressAfterSilence ().empty ());
}

void leavesAPageAloneThatAnswersLateOrNeverSpoke ()
{
    PageWatch page (Origin);
    page.opening ();
    for (int question = 0; question < 20; ++question) {
        CHECK (!page.fellSilent ());
    }
    page.answered ();
    for (int question = 0; question < 20; ++question) {
        CHECK (!page.fellSilent ());
        if (question % 4 == 3) {
            page.answered ();
        }
    }
}

}

int main ()
{
    noticesAWorkspaceThatCannotBeReached ();
    noticesASignInPageThatCannotBeReached ();
    keepsAnOpenPageWhenAFrameFails ();
    retriesFromTheMessagePage ();
    reopensAPageThatDiedWhereItWas ();
    opensTheStartWhenAPageDiesTwice ();
    neverReopensAForeignPage ();
    leavesAPageAloneThatAnswersLateOrNeverSpoke ();
    return checks::report ("page");
}
