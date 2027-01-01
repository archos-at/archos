#pragma once

#include "connector_session.hpp"
#include "devkit.hpp"
#include "dock_place.hpp"
#include "installation.hpp"
#include "page_watch.hpp"
#include "pages.hpp"
#include "platform.hpp"
#include "project_watch.hpp"
#include "workspace_address.hpp"

namespace workspace_panel {

struct PaletteContext {
    const Installation& installation;
    MainThread& mainThread;
    ConnectorSession& session;
    Language language;
    short menu;
};

class WorkspacePalette final : public DG::Palette, public DG::PanelObserver {
public:
    static GSErrCode registerWithArchicad ();
    static void useContext (const PaletteContext& context);
    static void open ();
    static void openAt (WorkspacePlace place);
    static void toggle ();
    static void reload ();
    static void place (DockPlace place);
    static bool isOpen ();
    static bool wasClosedByPerson ();
    static void projectChanged (ProjectWatch::Event event);
    static void release ();

    ~WorkspacePalette () override;

private:
    enum class Stage { ShowingLoadingPage, ShowingWorkspace };

    static const GS::Guid guid;
    static GS::Ref<WorkspacePalette> instance;
    static const PaletteContext* sharedContext;

    const PaletteContext& context;
    DG::Browser browser;
    DG::CenterText waiting;
    PageWatch page;
    ProjectWatch project;
    Stage stage = Stage::ShowingLoadingPage;
    WorkspacePlace wanted = WorkspacePlace::Start;
    bool hiddenByArchicad = false;
    bool closedByPerson = false;
    std::int64_t browserOpenedAtMs = 0;
    const std::unique_ptr<PointerShape> pointer = PointerShape::create ();

    explicit WorkspacePalette (const PaletteContext& context);

    static GSErrCode answerArchicad (Int32 paletteId, API_PaletteMessageID message, GS::IntPtr parameter);

    void showPalette ();
    void hidePalette ();
    void prepareForPerson ();
    Theme theme () const;

    void watchBrowser ();
    void refuseBluetooth ();
    void giveBridgeToPage ();
    void leaveLoadingPage ();
    void openWorkspace ();
    void openAddress (const std::string& address);
    void reopenPage ();
    void watchLife ();
    void askPage ();
    void goTo (WorkspacePlace place);
    void reloadPage ();
    void dock (DockPlace place);
    void followProject (ProjectWatch::Event event);
    void showUnreachable ();
    void keepPointerShape ();
    bool openInBrowser (const std::string& path);
    bool handToBrowser (const std::string& address);

    void PanelResized (const DG::PanelResizeEvent& event) override;
    void PanelCloseRequested (const DG::PanelCloseRequestEvent& event, bool* accepted) override;
};

}
