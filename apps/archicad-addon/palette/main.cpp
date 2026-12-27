#include "connector_host.hpp"
#include "devkit.hpp"
#include "greeting.hpp"
#include "resource_ids.hpp"
#include "workspace_palette.hpp"

#include <memory>

using namespace workspace_panel;

namespace {

const std::int64_t GreetingLookMs = 1500;

struct AddOn {
    Installation installation;
    std::unique_ptr<MainThread> mainThread;
    std::unique_ptr<ConnectorHost> connector;
    std::unique_ptr<PaletteContext> palette;
    std::unique_ptr<Greeting> greeting;
};

std::unique_ptr<AddOn> addOn;

API_ServerApplicationInfo archicad ()
{
    API_ServerApplicationInfo info;
    ACAPI_GetReleaseNumber (&info);
    return info;
}

Language archicadLanguage ()
{
    return languageOfArchicad (utf8Text (archicad ().language));
}

DockPlace dockPlaceOf (short item)
{
    return item == DOCK_LEFT ? DockPlace::Left : item == DOCK_RIGHT ? DockPlace::Right : DockPlace::Floating;
}

struct Menu {
    short english;
    short german;
    GSFlags separators;
    void (*chosen) (short item);

    short in (Language language) const { return language == Language::German ? german : english; }
};

const Menu Show = { MENU_ENGLISH, MENU_GERMAN, MenuFlag_Default, [] (short) { WorkspacePalette::toggle (); } };
const Menu Menus[] = {
    Show,
    { LISTS_MENU_ENGLISH, LISTS_MENU_GERMAN, MenuFlag_SeparatorBefore, [] (short) { WorkspacePalette::openAt (WorkspacePlace::Lists); } },
    { STAMPS_MENU_ENGLISH, STAMPS_MENU_GERMAN, MenuFlag_Default, [] (short) { WorkspacePalette::openAt (WorkspacePlace::Stamps); } },
    { CHECK_MENU_ENGLISH, CHECK_MENU_GERMAN, MenuFlag_Default, [] (short) { WorkspacePalette::openAt (WorkspacePlace::Check); } },
    { DOCKING_MENU_ENGLISH, DOCKING_MENU_GERMAN, MenuFlag_SeparatorBefore, [] (short item) { WorkspacePalette::place (dockPlaceOf (item)); } },
    { RELOAD_MENU_ENGLISH, RELOAD_MENU_GERMAN, MenuFlag_Default, [] (short) { WorkspacePalette::reload (); } },
    { INSTALLATION_MENU_ENGLISH, INSTALLATION_MENU_GERMAN, MenuFlag_SeparatorBefore, [] (short) { WorkspacePalette::openAt (WorkspacePlace::Installation); } },
};

GSErrCode answerMenu (const API_MenuParams* params)
{
    for (const Menu& menu : Menus) {
        if (params->menuItemRef.menuResID == menu.english || params->menuItemRef.menuResID == menu.german) {
            menu.chosen (static_cast<short> (params->menuItemRef.itemIndex));
        }
    }
    return NoError;
}

void lookAfterGreeting ()
{
    addOn->mainThread->postLater (GreetingLookMs, [] {
        if (addOn == nullptr) {
            return;
        }
        const Greeting::Step step = addOn->greeting->look (WorkspacePalette::isOpen (), WorkspacePalette::wasClosedByPerson ());
        if (step == Greeting::Step::Done) {
            rememberGreetingAfter (addOn->installation.installedAt);
            return;
        }
        if (step == Greeting::Step::Open) {
            WorkspacePalette::open ();
        }
        lookAfterGreeting ();
    });
}

void greetAfterInstallation ()
{
    addOn->mainThread->post ([] {
        if (addOn == nullptr || addOn->greeting != nullptr || hasGreetedAfter (addOn->installation.installedAt)) {
            return;
        }
        addOn->greeting.reset (new Greeting ());
        lookAfterGreeting ();
    });
}

GSErrCode followProject (API_NotifyEventID event, Int32)
{
    if (event == APINotify_Open) {
        WorkspacePalette::projectChanged (ProjectWatch::Event::Opened);
    } else if (event == APINotify_Save) {
        WorkspacePalette::projectChanged (ProjectWatch::Event::Saved);
    } else {
        WorkspacePalette::projectChanged (ProjectWatch::Event::New);
    }
    if (event != APINotify_Save && addOn != nullptr) {
        greetAfterInstallation ();
    }
    return NoError;
}

}

API_AddonType CheckEnvironment (API_EnvirParams* environment)
{
    const bool german = languageOfArchicad (utf8Text (environment->serverInfo.language)) == Language::German;
    const short texts = german ? ADDON_INFO_GERMAN : ADDON_INFO;
    RSGetIndString (&environment->addOnInfo.name, texts, ADDON_NAME, ACAPI_GetOwnResModule ());
    RSGetIndString (&environment->addOnInfo.description, texts, ADDON_DESCRIPTION, ACAPI_GetOwnResModule ());
    return environment->serverInfo.runningInBackground ? APIAddon_DontRegister : APIAddon_Preload;
}

GSErrCode RegisterInterface ()
{
    const Language language = archicadLanguage ();
    for (const Menu& menu : Menus) {
        const GSErrCode error = registerMenu (menu.in (language), menu.separators);
        if (error != NoError) {
            return error;
        }
    }
    return NoError;
}

GSErrCode Initialize ()
{
    const Language language = archicadLanguage ();
    std::unique_ptr<AddOn> starting (new AddOn ());
    starting->installation = readInstallation ();
    starting->mainThread = MainThread::create ();
    if (starting->mainThread == nullptr) {
        return APIERR_GENERAL;
    }
    starting->connector.reset (new ConnectorHost (starting->installation, *starting->mainThread, textsIn (language)));
    starting->palette.reset (new PaletteContext {
        starting->installation, *starting->mainThread, starting->connector->session (), language, Show.in (language) });
    addOn = std::move (starting);
    ACAPI_KeepInMemory (true);
    WorkspacePalette::useContext (*addOn->palette);

    GSErrCode error = NoError;
    for (const Menu& menu : Menus) {
        if (error == NoError) {
            error = installMenuHandler (menu.in (language), answerMenu);
        }
    }
    if (error == NoError) {
        error = WorkspacePalette::registerWithArchicad ();
    }
    if (error == NoError) {
        error = catchProjectEvents (followProject);
    }
    if (error == NoError && addOn->installation.hasAddress ()) {
        addOn->connector->session ().start ();
    }
    return error;
}

GSErrCode FreeData ()
{
    WorkspacePalette::release ();
    addOn.reset ();
    return NoError;
}
