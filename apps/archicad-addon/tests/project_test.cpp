#include "check.hpp"
#include "project_watch.hpp"

using namespace workspace_panel;
using Event = ProjectWatch::Event;

namespace {

const std::string House = "C:\\Projects\\House.pln";
const std::string School = "C:\\Projects\\School.pln";

void reloadsForAnotherProject ()
{
    ProjectWatch watch;
    watch.shown (House);
    CHECK (watch.needsReload (Event::Opened, School));
    CHECK (!watch.needsReload (Event::Opened, School));
    CHECK (watch.needsReload (Event::Opened, House));
}

void staysWhenTheSameProjectIsOpenedOrSaved ()
{
    ProjectWatch watch;
    watch.shown (House);
    CHECK (!watch.needsReload (Event::Opened, House));
    CHECK (!watch.needsReload (Event::Saved, House));
}

void staysWhenTheProjectIsSavedUnderAnotherName ()
{
    ProjectWatch watch;
    watch.shown (House);
    CHECK (!watch.needsReload (Event::Saved, School));
    CHECK (!watch.needsReload (Event::Opened, School));
    CHECK (watch.needsReload (Event::Opened, House));
}

void tellsNewProjectsApart ()
{
    ProjectWatch watch;
    watch.shown (House);
    CHECK (watch.needsReload (Event::New, ""));
    CHECK (watch.needsReload (Event::New, ""));
    CHECK (!watch.needsReload (Event::Saved, House));
    CHECK (!watch.needsReload (Event::Opened, House));
}

void namesAProjectAsArchicadDoes ()
{
    CHECK_EQUAL (projectName (House), "House");
    CHECK_EQUAL (projectName ("/Users/anna/Lindengasse 12.1.pln"), "Lindengasse 12.1");
    CHECK_EQUAL (projectName ("Macintosh HD:Lindengasse 12"), "Lindengasse 12");
    CHECK_EQUAL (projectName (""), "");
}

void reloadsForTheFirstProjectAfterTheStart ()
{
    ProjectWatch watch;
    CHECK (watch.needsReload (Event::Opened, House));
}

}

int main ()
{
    namesAProjectAsArchicadDoes ();
    reloadsForAnotherProject ();
    staysWhenTheSameProjectIsOpenedOrSaved ();
    staysWhenTheProjectIsSavedUnderAnotherName ();
    tellsNewProjectsApart ();
    reloadsForTheFirstProjectAfterTheStart ();
    return checks::report ("project");
}
