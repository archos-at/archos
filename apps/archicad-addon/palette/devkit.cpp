#include "devkit.hpp"

#include "resource_ids.hpp"

namespace workspace_panel {

static const Int32 GreetingPreferences = 1;

GS::UniString uniText (const std::string& text)
{
    return GS::UniString (text.c_str (), CC_UTF8);
}

std::string utf8Text (const GS::UniString& text)
{
    return std::string (text.ToCStr (CC_UTF8).Get ());
}

#if defined (ServerMainVers_2700)

GSErrCode registerMenu (short menu, GSFlags separators)
{
    return ACAPI_MenuItem_RegisterMenu (menu, 0, MenuCode_UserDef, separators);
}

GSErrCode installMenuHandler (short menu, APIMenuCommandProc* handler)
{
    return ACAPI_MenuItem_InstallMenuHandler (menu, handler);
}

static GSErrCode installProjectEventHandler (GSFlags events, APIProjectEventHandlerProc* handler)
{
    return ACAPI_ProjectOperation_CatchProjectEvent (events, handler);
}

static GSErrCode readProject (API_ProjectInfo& project)
{
    return ACAPI_ProjectOperation_Project (&project);
}

static void readFlags (API_MenuItemRef& item, GSFlags& flags)
{
    ACAPI_MenuItem_GetMenuItemFlags (&item, &flags);
}

static void writeFlags (API_MenuItemRef& item, GSFlags& flags)
{
    ACAPI_MenuItem_SetMenuItemFlags (&item, &flags);
}

void turnOffContextMenu (DG::Browser& browser)
{
    browser.SetContextMenuMode (DG::BrowserBase::ContextMenuMode::Disabled);
}

#else

GSErrCode registerMenu (short menu, GSFlags separators)
{
    return ACAPI_Register_Menu (menu, 0, MenuCode_UserDef, separators);
}

GSErrCode installMenuHandler (short menu, APIMenuCommandProc* handler)
{
    return ACAPI_Install_MenuHandler (menu, handler);
}

static GSErrCode installProjectEventHandler (GSFlags events, APIProjectEventHandlerProc* handler)
{
    return ACAPI_Notify_CatchProjectEvent (events, handler);
}

static GSErrCode readProject (API_ProjectInfo& project)
{
    return ACAPI_Environment (APIEnv_ProjectID, &project);
}

static void readFlags (API_MenuItemRef& item, GSFlags& flags)
{
    ACAPI_Interface (APIIo_GetMenuItemFlagsID, &item, &flags);
}

static void writeFlags (API_MenuItemRef& item, GSFlags& flags)
{
    ACAPI_Interface (APIIo_SetMenuItemFlagsID, &item, &flags);
}

void turnOffContextMenu (DG::Browser& browser)
{
    browser.DisableContextMenu ();
}

#endif

void checkMenuItem (short menu, bool checked)
{
    API_MenuItemRef item = {};
    item.menuResID = menu;
    item.itemIndex = MENU_SHOW_PALETTE;
    GSFlags flags = 0;
    readFlags (item, flags);
    if (checked) {
        flags |= API_MenuItemChecked;
    } else {
        flags &= ~static_cast<GSFlags> (API_MenuItemChecked);
    }
    writeFlags (item, flags);
}

GSErrCode catchProjectEvents (APIProjectEventHandlerProc* handler)
{
    return installProjectEventHandler (APINotify_New | APINotify_NewAndReset | APINotify_Open | APINotify_Save, handler);
}

std::string currentProject ()
{
    API_ProjectInfo project;
    if (readProject (project) != NoError || project.untitled || project.projectPath == nullptr) {
        return std::string ();
    }
    return utf8Text (*project.projectPath);
}

bool hasGreetedAfter (std::int64_t installedAt)
{
    const GSSize expected = static_cast<GSSize> (sizeof (installedAt));
    Int32 version = 0;
    GSSize size = 0;
    std::int64_t seen = 0;
    if (ACAPI_GetPreferences (&version, &size, nullptr) == NoError && version == GreetingPreferences && size == expected) {
        ACAPI_GetPreferences (&version, &size, &seen);
    }
    return seen == installedAt;
}

void rememberGreetingAfter (std::int64_t installedAt)
{
    ACAPI_SetPreferences (GreetingPreferences, static_cast<GSSize> (sizeof (installedAt)), &installedAt);
}

void tellPerson (const std::string& text)
{
    ACAPI_WriteReport ("%s", true, text.c_str ());
}

bool isDarkMode ()
{
#if defined (ServerMainVers_2900)
    return DG::IsDarkMode ();
#else
    return false;
#endif
}

}
