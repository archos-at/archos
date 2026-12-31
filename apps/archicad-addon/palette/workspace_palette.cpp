#include "workspace_palette.hpp"

#include "resource_ids.hpp"
#include "workspace_address.hpp"

namespace workspace_panel {

namespace {

const std::int64_t LoadingPagePatienceMs = 1500;
const std::int64_t BrowserPauseMs = 1000;
const std::int64_t PointerLookMs = 250;
const std::int64_t LifeQuestionMs = 5000;
const short SmallestWidth = 320;
const short SmallestHeight = 240;
const short WaitingLineHeight = 24;

std::string textFrom (const GS::Ref<JS::Base>& parameter)
{
    const GS::Ref<JS::Value> value = GS::DynamicCast<JS::Value> (parameter);
    return value != nullptr && value->GetType () == JS::Value::STRING ? utf8Text (value->GetString ()) : std::string ();
}

GS::Ref<JS::Base> answer (bool accepted)
{
    return GS::Ref<JS::Base> (new JS::Value (accepted));
}

DG::Rect middleLine (short width, short height)
{
    const short top = height / 2 - WaitingLineHeight / 2;
    return DG::Rect (0, top, width, top + WaitingLineHeight);
}

}

const GS::Guid WorkspacePalette::guid ("{8D0B6A57-3C1E-4F92-A6B4-51E7C29F0D38}");
GS::Ref<WorkspacePalette> WorkspacePalette::instance;
const PaletteContext* WorkspacePalette::sharedContext = nullptr;

WorkspacePalette::WorkspacePalette (const PaletteContext& context) :
    DG::Palette (ACAPI_GetOwnResModule (), PALETTE, ACAPI_GetOwnResModule (), guid),
    context (context),
    browser (GetReference (), PALETTE_BROWSER),
    waiting (*this, middleLine (GetClientWidth (), GetClientHeight ()), DG::StaticText::NoFrame, DG::StaticText::VCenter),
    page (context.installation.origin)
{
    Attach (*this);
    BeginEventProcessing ();
    browser.Hide ();
    waiting.SetText (uniText (textsIn (context.language).loading));
    waiting.Show ();
    turnOffContextMenu (browser);
    watchBrowser ();
    giveBridgeToPage ();
    if (context.installation.hasAddress ()) {
        browser.LoadHTML (uniText (loadingPage (textsIn (context.language), theme (), context.language)));
    } else {
        browser.LoadHTML (uniText (badAddressPage (textsIn (context.language), theme (), context.language)));
    }
    context.mainThread.postLater (LoadingPagePatienceMs, [] {
        if (instance != nullptr) {
            instance->leaveLoadingPage ();
        }
    });
    keepPointerShape ();
    watchLife ();
}

WorkspacePalette::~WorkspacePalette ()
{
    EndEventProcessing ();
}

GSErrCode WorkspacePalette::registerWithArchicad ()
{
    return ACAPI_RegisterModelessWindow (static_cast<Int32> (GS::CalculateHashValue (guid)), answerArchicad,
        API_PalEnabled_FloorPlan | API_PalEnabled_Section | API_PalEnabled_Elevation | API_PalEnabled_InteriorElevation |
            API_PalEnabled_3D | API_PalEnabled_Detail | API_PalEnabled_Worksheet | API_PalEnabled_Layout | API_PalEnabled_DocumentFrom3D,
        GSGuid2APIGuid (guid));
}

void WorkspacePalette::useContext (const PaletteContext& context)
{
    sharedContext = &context;
}

void WorkspacePalette::release ()
{
    instance = nullptr;
    sharedContext = nullptr;
}

bool WorkspacePalette::isOpen ()
{
    return instance != nullptr && (instance->IsVisible () || instance->hiddenByArchicad);
}

bool WorkspacePalette::wasClosedByPerson ()
{
    return instance != nullptr && instance->closedByPerson;
}

void WorkspacePalette::open ()
{
    if (sharedContext == nullptr) {
        return;
    }
    if (instance == nullptr) {
        instance = new WorkspacePalette (*sharedContext);
    }
    instance->prepareForPerson ();
    instance->showPalette ();
}

void WorkspacePalette::openAt (WorkspacePlace place)
{
    open ();
    if (instance != nullptr) {
        instance->goTo (place);
    }
}

void WorkspacePalette::toggle ()
{
    if (isOpen ()) {
        instance->closedByPerson = true;
        instance->hidePalette ();
    } else {
        open ();
    }
}

void WorkspacePalette::reload ()
{
    const bool staysOpen = instance != nullptr && !instance->page.needsReload ();
    open ();
    if (staysOpen) {
        instance->reloadPage ();
    }
}

void WorkspacePalette::place (DockPlace place)
{
    open ();
    if (instance != nullptr) {
        instance->dock (place);
    }
}

void WorkspacePalette::projectChanged (ProjectWatch::Event event)
{
    if (instance == nullptr) {
        return;
    }
    instance->context.mainThread.post ([event] {
        if (instance != nullptr) {
            instance->followProject (event);
        }
    });
}

GSErrCode WorkspacePalette::answerArchicad (Int32, API_PaletteMessageID message, GS::IntPtr parameter)
{
    switch (message) {
        case APIPalMsg_OpenPalette:
            open ();
            break;
        case APIPalMsg_ClosePalette:
            if (instance != nullptr) {
                instance->hidePalette ();
            }
            break;
        case APIPalMsg_HidePalette_Begin:
            if (instance != nullptr && instance->IsVisible ()) {
                instance->hiddenByArchicad = true;
                instance->Hide ();
            }
            break;
        case APIPalMsg_HidePalette_End:
            if (instance != nullptr && instance->hiddenByArchicad) {
                instance->showPalette ();
            }
            break;
        case APIPalMsg_IsPaletteVisible:
            *reinterpret_cast<bool*> (parameter) = isOpen ();
            break;
        default:
            break;
    }
    return NoError;
}

void WorkspacePalette::showPalette ()
{
    hiddenByArchicad = false;
    SetMinClientSize (SmallestWidth, SmallestHeight);
    Show ();
    checkMenuItem (context.menu, true);
}

void WorkspacePalette::hidePalette ()
{
    hiddenByArchicad = false;
    Hide ();
    checkMenuItem (context.menu, false);
}

void WorkspacePalette::prepareForPerson ()
{
    if (!context.installation.hasAddress ()) {
        return;
    }
    context.session.retryAfterProblem ();
    if (stage == Stage::ShowingWorkspace && page.needsReload ()) {
        reopenPage ();
    }
}

Theme WorkspacePalette::theme () const
{
    return isDarkMode () ? Theme::Dark : Theme::Light;
}

void WorkspacePalette::watchBrowser ()
{
    browser.onUrlChanged += [this] (const DG::BrowserBase&, const DG::BrowserURLChangeArg& event) {
        page.addressChanged (utf8Text (event.newURL));
        refuseBluetooth ();
    };
    browser.onLoadingStateChange += [this] (const DG::BrowserBase&, const DG::BrowserLoadingStateChangeArg& event) {
        if (event.isLoading) {
            refuseBluetooth ();
            return;
        }
        if (stage == Stage::ShowingLoadingPage) {
            context.mainThread.post ([] {
                if (instance != nullptr) {
                    instance->leaveLoadingPage ();
                }
            });
        } else if (page.finishedWithoutPage ()) {
            showUnreachable ();
        } else if (context.installation.hasAddress ()) {
            browser.ExecuteJS (uniText (lifeQuestion (context.installation.origin)));
        }
    };
#if defined (ServerMainVers_2900)
    browser.onNewTabRequested += [this] (const DG::BrowserBase&, const DG::BrowserNewTabArg& event) {
        std::string address;
        if (event.userGesture && webPageAddress (utf8Text (event.url), address)) {
            handToBrowser (address);
        }
    };
#endif
    browser.onLoadError += [this] (const DG::BrowserBase&, const DG::BrowserLoadErrorArg& event) {
        const bool aborted = event.errorCode == DG::BrowserLoadErrorArg::LoadErrorCode::Aborted;
        if (stage == Stage::ShowingWorkspace && page.failedForGood (utf8Text (event.url), aborted)) {
            showUnreachable ();
        }
    };
}

void WorkspacePalette::refuseBluetooth ()
{
    if (!canUseBluetooth ()) {
        browser.ExecuteJS (uniText (bluetoothRefusal ()));
    }
}

void WorkspacePalette::giveBridgeToPage ()
{
    JS::Object* const host = new JS::Object ("CadHost");
    host->AddItem (new JS::Function ("getStatus", [this] (GS::Ref<JS::Base>) {
        return GS::Ref<JS::Base> (new JS::Value (uniText (context.session.status ())));
    }));
    host->AddItem (new JS::Function ("connect", [this] (GS::Ref<JS::Base> code) {
        return answer (context.session.connect (textFrom (code)));
    }));
    host->AddItem (new JS::Function ("openInBrowser", [this] (GS::Ref<JS::Base> path) {
        return answer (openInBrowser (textFrom (path)));
    }));
    host->AddItem (new JS::Function ("alive", [this] (GS::Ref<JS::Base>) {
        page.answered ();
        return answer (true);
    }));
    host->AddItem (new JS::Function ("unserved", [this] (GS::Ref<JS::Base>) {
        const bool isNews = stage == Stage::ShowingWorkspace && page.unserved ();
        if (isNews) {
            showUnreachable ();
        }
        return answer (isNews);
    }));
    browser.RegisterAsynchJSObject (host);
}

void WorkspacePalette::leaveLoadingPage ()
{
    if (stage == Stage::ShowingWorkspace) {
        return;
    }
    stage = Stage::ShowingWorkspace;
    waiting.Hide ();
    browser.Show ();
    if (context.installation.hasAddress ()) {
        openWorkspace ();
    }
}

void WorkspacePalette::openWorkspace ()
{
    openAddress (placeAddress (context.installation.origin, wanted, context.language));
    wanted = WorkspacePlace::Start;
}

void WorkspacePalette::openAddress (const std::string& address)
{
    page.opening (address);
    project.shown (currentProject ());
    context.session.projectShown (currentProject ());
    browser.LoadURL (uniText (address));
}

void WorkspacePalette::reopenPage ()
{
    const std::string address = page.addressToReopen ();
    if (address.empty ()) {
        openWorkspace ();
    } else {
        openAddress (address);
    }
}

/* The DevKit never says that the process behind the page has died; the palette only stays blank. */
void WorkspacePalette::watchLife ()
{
    context.mainThread.postLater (LifeQuestionMs, [] {
        if (instance != nullptr) {
            instance->askPage ();
            instance->watchLife ();
        }
    });
}

void WorkspacePalette::askPage ()
{
    if (stage != Stage::ShowingWorkspace || !context.installation.hasAddress () || !IsVisible ()) {
        return;
    }
    if (page.fellSilent ()) {
        reopenPage ();
        return;
    }
    browser.ExecuteJS (uniText (lifeQuestion (context.installation.origin)));
}

void WorkspacePalette::goTo (WorkspacePlace place)
{
    wanted = place;
    if (stage == Stage::ShowingWorkspace && context.installation.hasAddress ()) {
        openWorkspace ();
    }
}

void WorkspacePalette::reloadPage ()
{
    if (stage != Stage::ShowingWorkspace || !context.installation.hasAddress ()) {
        return;
    }
    if (page.isElsewhere ()) {
        openAddress (page.addressAsked ());
    } else {
        browser.Reload ();
    }
}

void WorkspacePalette::dock (DockPlace place)
{
    const short width = GetWidth ();
    if (IsDocked ()) {
        UnDock ();
    }
    if (place != DockPlace::Floating && !dockBesidePlan (guid, place, width)) {
        tellPerson (textsIn (context.language).cannotDock);
    }
}

void WorkspacePalette::followProject (ProjectWatch::Event event)
{
    context.session.projectShown (currentProject ());
    if (stage == Stage::ShowingWorkspace && context.installation.hasAddress () && project.needsReload (event, currentProject ())) {
        openWorkspace ();
    }
}

void WorkspacePalette::showUnreachable ()
{
    context.mainThread.post ([] {
        if (instance != nullptr) {
            const PaletteContext& context = instance->context;
            instance->browser.LoadHTML (uniText (unreachablePage (
                textsIn (context.language), instance->theme (), context.language, context.installation.origin, instance->page.addressAsked ())));
        }
    });
}

bool WorkspacePalette::openInBrowser (const std::string& path)
{
    std::string address;
    return context.installation.hasAddress () && browserAddress (context.installation.origin, path, address) && handToBrowser (address);
}

bool WorkspacePalette::handToBrowser (const std::string& address)
{
    const std::int64_t now = steadyMs ();
    if (browserOpenedAtMs != 0 && now - browserOpenedAtMs < BrowserPauseMs) {
        return false;
    }
    browserOpenedAtMs = now;
    openInSystemBrowser (address);
    return true;
}

/* Archicad leaves the pointer of its last step standing, busy or a tool, even over this palette. */
void WorkspacePalette::keepPointerShape ()
{
    if (IsVisible ()) {
        pointer->keepOver (DGGetDialogWindow (GetId ()));
    }
    context.mainThread.postLater (PointerLookMs, [] {
        if (instance != nullptr) {
            instance->keepPointerShape ();
        }
    });
}

void WorkspacePalette::PanelResized (const DG::PanelResizeEvent& event)
{
    BeginMoveResizeItems ();
    browser.Resize (event.GetHorizontalChange (), event.GetVerticalChange ());
    waiting.MoveAndResize (0, event.GetVerticalChange () / 2, event.GetHorizontalChange (), 0);
    EndMoveResizeItems ();
}

void WorkspacePalette::PanelCloseRequested (const DG::PanelCloseRequestEvent&, bool* accepted)
{
    closedByPerson = true;
    hidePalette ();
    *accepted = true;
}

}
