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

short menuIn (Language language)
{
    return language == Language::German ? MENU_GERMAN : MENU_ENGLISH;
}

short installationMenuIn (Language language)
{
    return language == Language::German ? INSTALLATION_MENU_GERMAN : INSTALLATION_MENU_ENGLISH;
}

GSErrCode answerMenu (const API_MenuParams* params)
{
    if (params->menuItemRef.menuResID == INSTALLATION_MENU_GERMAN || params->menuItemRef.menuResID == INSTALLATION_MENU_ENGLISH) {
        WorkspacePalette::openAt (WorkspacePlace::Installation);
    } else {
        WorkspacePalette::toggle ();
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
    GSErrCode error = registerMenu (menuIn (language));
    if (error == NoError) {
        error = registerMenu (installationMenuIn (language));
    }
    return error;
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
        starting->installation, *starting->mainThread, starting->connector->session (), language, menuIn (language) });
    addOn = std::move (starting);
    ACAPI_KeepInMemory (true);
    WorkspacePalette::useContext (*addOn->palette);

    GSErrCode error = installMenuHandler (menuIn (language), answerMenu);
    if (error == NoError) {
        error = installMenuHandler (installationMenuIn (language), answerMenu);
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
