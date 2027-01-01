#include "check.hpp"
#include "page_watch.hpp"
#include "pages.hpp"
#include "places.hpp"

using namespace workspace_panel;

namespace {

const std::string Origin = "https://app.example.com";
const std::string Start = Origin + "/app/cad?lang=de";

void noticesAWorkspaceThatCannotBeReached ()
{
    PageWatch page (Origin);
    page.opening (Start);
    CHECK (page.failedForGood (Origin + "/", false));
    CHECK (page.needsReload ());
    CHECK (!page.finishedWithoutPage ());
    page.opening (Start);
    CHECK (!page.needsReload ());
}

void noticesASignInPageThatCannotBeReached ()
{
    PageWatch page (Origin);
    page.opening (Start);
    CHECK (!page.failedForGood ("https://login.example.org/authorize", false));
    CHECK (page.finishedWithoutPage ());
    CHECK (page.needsReload ());
}

void keepsAnOpenPageWhenAFrameFails ()
{
    PageWatch page (Origin);
    page.opening (Start);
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
    page.opening (Start);
    page.failedForGood (Origin + "/", false);
    page.addressChanged ("data:text/html,x");
    CHECK (page.needsReload ());
    CHECK (page.failedForGood (Origin + "/", false));
    page.addressChanged (Origin + "/");
    CHECK (!page.finishedWithoutPage ());
    CHECK (!page.needsReload ());
}

void triesAgainWhatWasAsked ()
{
    const std::string task = Start + "&task=lists";
    PageWatch page (Origin);
    page.opening (task);
    page.failedForGood (task, false);
    CHECK_EQUAL (page.addressToReopen (), task);
    CHECK_EQUAL (page.addressToReopen (), task);
    page.opening (Start);
    page.addressChanged (Origin + "/projects/1");
    page.finishedWithoutPage ();
    page.failedForGood (Origin + "/projects/1", false);
    CHECK_EQUAL (page.addressAsked (), Origin + "/projects/1");
    page.opening (task);
    page.addressChanged (task);
    page.failedForGood (Origin + "/embedded", false);
    CHECK_EQUAL (page.addressAsked (), task);
    page.opening (Start);
    page.failedForGood ("https://login.example.org/authorize", false);
    page.finishedWithoutPage ();
    CHECK_EQUAL (page.addressToReopen (), Start);
}

void noticesAnErrorPageInPlaceOfTheWorkspace ()
{
    PageWatch page (Origin);
    page.opening (Start);
    CHECK (!page.unserved ());
    page.addressChanged (Origin + "/projects/1");
    CHECK (!page.finishedWithoutPage ());
    CHECK (page.unserved ());
    CHECK (!page.unserved ());
    CHECK (page.needsReload ());
    CHECK_EQUAL (page.addressToReopen (), Origin + "/projects/1");
    page.opening (Start);
    page.addressChanged (Origin + "/api/auth/callback?code=used");
    CHECK (page.unserved ());
    CHECK_EQUAL (page.addressToReopen (), Start);
}

void knowsWhenThePageIsNoneOfTheWorkspace ()
{
    PageWatch page (Origin);
    page.opening (Start);
    CHECK (!page.isElsewhere ());
    page.addressChanged (Origin + "/app/cad");
    CHECK (!page.isElsewhere ());
    page.addressChanged ("https://login.example.org/authorize");
    CHECK (page.isElsewhere ());
    page.addressChanged (Origin + "/api/documents/1/file");
    CHECK (page.isElsewhere ());
}

void theOwnMessagePageComesBackByItself ()
{
    const std::string page = unreachablePage (textsIn (Language::German), Theme::Light, Language::German, Origin, Start + "&task=lists");
    CHECK (page.find ("href=\"" + Start + "&amp;task=lists\"") != std::string::npos);
    CHECK (page.find (Origin + PicturePlace) != std::string::npos);
    CHECK (page.find ("setTimeout(function(){if(!leaving)location.replace(again.href);},60000)") != std::string::npos);
    CHECK (page.find ("{") == page.find ("{color-scheme"));
}

void reopensAPageThatDiedWhereItWas ()
{
    PageWatch page (Origin);
    page.opening (Start);
    page.addressChanged (Origin + "/projects/1/documents");
    page.finishedWithoutPage ();
    page.answered ();
    for (int question = 0; question < 4; ++question) {
        CHECK (!page.fellSilent ());
    }
    CHECK (page.needsReload ());
    CHECK (page.fellSilent ());
    CHECK (page.addressToReopen () == Origin + "/projects/1/documents");
    page.opening (Start);
    CHECK (!page.needsReload ());
}

void opensTheStartWhenAPageDiesTwice ()
{
    PageWatch page (Origin);
    page.addressChanged (Origin + "/projects");
    CHECK (page.addressToReopen () == Origin + "/projects");
    page.opening (Start);
    page.addressChanged (Origin + "/projects");
    CHECK (page.addressToReopen ().empty ());
}

void neverReopensAForeignPage ()
{
    PageWatch page (Origin);
    page.addressChanged ("https://login.example.org/authorize");
    CHECK (page.addressToReopen ().empty ());
}

void leavesAPageAloneThatAnswersLateOrNeverSpoke ()
{
    PageWatch page (Origin);
    page.opening (Start);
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
    triesAgainWhatWasAsked ();
    noticesAnErrorPageInPlaceOfTheWorkspace ();
    knowsWhenThePageIsNoneOfTheWorkspace ();
    theOwnMessagePageComesBackByItself ();
    reopensAPageThatDiedWhereItWas ();
    opensTheStartWhenAPageDiesTwice ();
    neverReopensAForeignPage ();
    leavesAPageAloneThatAnswersLateOrNeverSpoke ();
    return checks::report ("page");
}
