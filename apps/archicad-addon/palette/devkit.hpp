#pragma once

#include "APIEnvir.h"
#include "ACAPinc.h"
#include "DGModule.hpp"
#include "DGBrowser.hpp"

#include <cstdint>
#include <string>

#if !defined (ServerMainVers_2700)
#include "DGBrowserJSHandler.hpp"

namespace JS {
using Base = DG::JSBase;
using Function = DG::JSFunction;
using Object = DG::JSObject;
using Value = DG::JSValue;
}
#endif

namespace workspace_panel {

GS::UniString uniText (const std::string& text);
std::string utf8Text (const GS::UniString& text);

GSErrCode registerMenu (short menu, GSFlags separators);
GSErrCode installMenuHandler (short menu, APIMenuCommandProc* handler);
void checkMenuItem (short menu, bool checked);
void turnOffContextMenu (DG::Browser& browser);
bool isDarkMode ();
void tellPerson (const std::string& text);

GSErrCode catchProjectEvents (APIProjectEventHandlerProc* handler);
std::string currentProject ();
bool hasGreetedAfter (std::int64_t installedAt);
void rememberGreetingAfter (std::int64_t installedAt);

}
