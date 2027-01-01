#include "pages.hpp"

#include "places.hpp"

namespace workspace_panel {

namespace {

struct Colors {
    const char* scheme;
    const char* surface;
    const char* ink;
    const char* quiet;
    const char* line;
};

const Colors light = { "light", "#fafaf9", "#0f0e0d", "#66635e", "#dad8d5" };
const Colors dark = { "dark", "#0f0e0d", "#f5f4f2", "#a6a39e", "#2c2a27" };

const char* const style =
    "html{color-scheme:{scheme};background:{surface}}"
    "body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;"
    "background:{surface};color:{ink};font:14px/1.5 system-ui,'Segoe UI',sans-serif}"
    "main{box-sizing:border-box;width:100%;max-width:360px;padding:24px;text-align:center}"
    "h1{margin:0 0 8px;font-size:16px;font-weight:600}"
    "p{margin:0;color:{quiet}}"
    "a{display:inline-block;margin-top:20px;padding:8px 16px;border-radius:6px;background:{ink};color:{surface};"
    "font-weight:600;text-decoration:none}"
    "a:focus-visible{outline:2px solid {ink};outline-offset:2px}"
    ".track{width:96px;height:2px;margin:16px auto 0;overflow:hidden;background:{line}}"
    ".track i{display:block;width:32px;height:2px;background:{ink};animation:run 1.4s ease-in-out infinite}"
    "@keyframes run{from{transform:translateX(-32px)}to{transform:translateX(96px)}}"
    "@media (prefers-reduced-motion:reduce){.track i{width:96px;animation:none;opacity:.4}}";

std::string escaped (const std::string& text)
{
    std::string safe = fillIn (text, "&", "&amp;");
    safe = fillIn (safe, "<", "&lt;");
    safe = fillIn (safe, ">", "&gt;");
    return fillIn (safe, "\"", "&quot;");
}

std::string page (Theme theme, Language language, const std::string& title, const std::string& body)
{
    const Colors& colors = theme == Theme::Dark ? dark : light;
    std::string css = fillIn (style, "{scheme}", colors.scheme);
    css = fillIn (css, "{surface}", colors.surface);
    css = fillIn (css, "{ink}", colors.ink);
    css = fillIn (css, "{quiet}", colors.quiet);
    css = fillIn (css, "{line}", colors.line);
    return "<!doctype html><html lang=\"" + languageTag (language) +
        "\"><head><meta charset=\"utf-8\"><title>" + escaped (title) + "</title><style>" + css +
        "</style></head><body><main>" + body + "</main></body></html>";
}

std::string messageBody (const std::string& title, const std::string& text)
{
    return "<h1>" + escaped (title) + "</h1><p>" + escaped (text) + "</p>";
}

/* A picture arrives only from a workspace that serves again; an address would also answer through a proxy's error page.
   The browser may refuse this page a picture from an office's own network, but never the way there: hence once a minute. */
std::string comesBackByItself (const std::string& origin)
{
    return
        "(function(){"
        "var again=document.querySelector('a');"
        "var leaving=false;"
        "var look=function(){"
        "if(leaving)return;"
        "var picture=new Image();"
        "picture.onload=function(){if(leaving)return;leaving=true;location.replace(again.href);};"
        "picture.src='" + origin + PicturePlace + "?at='+Date.now();};"
        "again.addEventListener('click',function(){leaving=true;});"
        "setInterval(look,5000);"
        "setTimeout(function(){if(!leaving)location.replace(again.href);},60000);"
        "addEventListener('online',look);"
        "})();";
}

}

std::string loadingPage (const Texts& texts, Theme theme, Language language)
{
    return page (theme, language, texts.loading,
        "<p role=\"status\">" + escaped (texts.loading) + "</p><div class=\"track\"><i></i></div>");
}

std::string unreachablePage (const Texts& texts, Theme theme, Language language, const std::string& origin, const std::string& address)
{
    return page (theme, language, texts.unreachableTitle,
        messageBody (texts.unreachableTitle, texts.unreachableText) +
        "<a href=\"" + escaped (address) + "\">" + escaped (texts.retry) + "</a>" +
        "<script>" + comesBackByItself (origin) + "</script>");
}

std::string badAddressPage (const Texts& texts, Theme theme, Language language)
{
    return page (theme, language, texts.badAddressTitle, messageBody (texts.badAddressTitle, texts.badAddressText));
}

std::string bluetoothRefusal ()
{
    return
        "(function(){"
        "if(window.bluetoothRefused)return;"
        "window.bluetoothRefused=true;"
        "var refuse=function(){return Promise.reject(new DOMException('No Bluetooth in this window','NotAllowedError'));};"
        "if(window.Bluetooth){"
        "Bluetooth.prototype.getAvailability=function(){return Promise.resolve(false);};"
        "Bluetooth.prototype.requestDevice=refuse;}"
        "if(window.CredentialsContainer)['get','create'].forEach(function(name){"
        "var original=CredentialsContainer.prototype[name];"
        "CredentialsContainer.prototype[name]=function(options){"
        "return options&&options.publicKey?refuse():original.apply(this,arguments);};});"
        "})();";
}

/* An older browser does not know the status it got; there, a page of the workspace without a single script is none. */
std::string lifeQuestion (const std::string& origin)
{
    return
        "(function(){"
        "if(!window.CadHost)return;"
        "var status=(performance.getEntriesByType('navigation')[0]||{}).responseStatus;"
        "var unserved=status?status>=502:"
        "location.origin==='" + origin + "'&&document.contentType==='text/html'&&document.readyState==='complete'&&!document.scripts.length;"
        "if(unserved&&CadHost.unserved)CadHost.unserved();"
        "else if(CadHost.alive)CadHost.alive();"
        "})();";
}

}
