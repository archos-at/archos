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

void ignoresACancelledLoad ()
{
    PageWatch page (Origin);
    page.opening ();
    CHECK (!page.failedForGood (Origin + "/", true));
    CHECK (!page.finishedWithoutPage ());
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

}

int main ()
{
    noticesAWorkspaceThatCannotBeReached ();
    noticesASignInPageThatCannotBeReached ();
    keepsAnOpenPageWhenAFrameFails ();
    ignoresACancelledLoad ();
    retriesFromTheMessagePage ();
    return checks::report ("page");
}
