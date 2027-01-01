#include "check.hpp"
#include "places.hpp"
#include "workspace_address.hpp"

using namespace workspace_panel;

namespace {

const std::string Origin = "https://app.example.com";

void readsOrigins ()
{
    const char* const accepted[][2] = {
        { "https://app.example.com", "https://app.example.com" }, { "https://app.example.com/", "https://app.example.com" },
        { "HTTPS://App.Example.com:8443", "https://app.example.com:8443" }, { "http://localhost:3000", "http://localhost:3000" },
        { "http://127.0.0.1:3000/", "http://127.0.0.1:3000" },
    };
    for (const auto& address : accepted) {
        std::string origin;
        CHECK (readWorkspaceOrigin (address[0], origin));
        CHECK_EQUAL (origin, address[1]);
    }
    const char* const refused[] = {
        "", "app.example.com", "//app.example.com", "http://app.example.com", "https://", "https:///x", "https://user@app.example.com",
        "https://user:pw@app.example.com", "https://app.example.com/path", "https://app.example.com?x", "https://app.example.com#x",
        "https://app.example.com:0", "https://app.example.com:99999", "https://app.example.com:", "https://app example.com",
        "https://app.example.com\\x", "https://app.example.com\"--x", "https://.example.com", "https://a..b", "https://-a.com",
        "https://app.example.com//", "file:///c:/x", "javascript:alert(1)", "https://localhost.evil@x", "http://localhost.example.com",
    };
    for (const char* const address : refused) {
        std::string origin = "untouched";
        CHECK (!readWorkspaceOrigin (address, origin));
        CHECK_EQUAL (origin, "untouched");
    }
}

void readsTheInstalledAddress ()
{
    std::string origin;
    CHECK (readInstalledOrigin ("{\"workspaceUrl\": \"https://office.example.com\"}\r\n", origin));
    CHECK_EQUAL (origin, "https://office.example.com");
    CHECK (!readInstalledOrigin ("{}", origin));
    CHECK (!readInstalledOrigin ("{\"workspaceUrl\": 3}", origin));
    CHECK (!readInstalledOrigin ("not json", origin));
}

void opensOnlyPathsOfTheWorkspace ()
{
    const char* const accepted[] = {
        "/", "/projects/7?tab=files&q=a%20b#page=3", "/a//b", "/%C3%B6sterreich", "/@office/x", "/a:b", "/projects/../login", "/x?next=https://b.example/",
    };
    for (const char* const path : accepted) {
        std::string address;
        CHECK (browserAddress (Origin, path, address));
        CHECK_EQUAL (address, Origin + path);
        CHECK (isUnderOrigin (Origin, address));
    }
    std::string filtered;
    CHECK (browserAddress (Origin, "/files?filter[type]=a", filtered));
    CHECK_EQUAL (filtered, Origin + "/files?filter%5Btype%5D=a");
    const std::string refused[] = {
        "", "projects", "//evil.example", "///evil.example", "/\\evil.example", "\\\\evil.example", "/%5Cevil.example", "/%5cevil.example",
        "/%2Fevil.example", "/%2f/evil.example", "%2F%2Fevil.example", "https://evil.example", "https:/evil.example", "javascript:alert(1)",
        "file:///c:/windows", "@evil.example", ".evil.example", ":443@evil.example", ":pw@evil.example/", " /x", "/x y", "/x\ty", "/x\r\nHost: y",
        "/%0d%0aSet-Cookie:x", "/%00", "/%1F", "/%7f", "/%", "/%4", "/%zz", "/x\"", "/x|calc", "/<x>", "/x^y", "/x`y", "/{x}",
        std::string ("/x\0y", 4), "/\xC3\xB6", "/%FF", "/%C0%AF", "/\x7f", "/" + std::string (3000, 'a'),
    };
    for (const std::string& path : refused) {
        std::string address = "untouched";
        CHECK (!browserAddress (Origin, path, address));
        CHECK_EQUAL (address, "untouched");
    }
}

void handsOnlyWebPagesToTheBrowser ()
{
    const std::string accepted[] = {
        "https://www.ris.bka.gv.at/Dokument.wxe?Abfrage=LrW&q=B%FCro#p5", "http://intranet.example:8080/x", "HTTPS://Example.com", Origin + "/app/files",
        "http://[::1]:8080/help", "https://[2001:db8::7]/", "http://[::ffff:192.0.2.1]",
    };
    for (const std::string& asked : accepted) {
        std::string address;
        CHECK (webPageAddress (asked, address));
        CHECK_EQUAL (address, asked);
    }
    std::string filtered;
    CHECK (webPageAddress ("http://[::1]/?filter[type]=a", filtered));
    CHECK_EQUAL (filtered, "http://[::1]/?filter%5Btype%5D=a");
    const std::string refused[] = {
        "", "/x", "https://", "https:///x", "file:///c:/windows", "javascript:alert(1)", "data:text/html,x", "about:blank", "ms-settings:x",
        "https://user@example.com/", "https://a.example/x y", "https://a.example/\"&calc", "https://a.example/\r\nx", "https://a.example/|x",
        "http://[::1", "http://[::1]8080/", "http://[::1]:/", "http://[]/", "http://[a.example]/", "http://x[::1]/", "http://[::1]@a.example/", "http://::1/",
        "https://a.example:0/", "https://a.example/" + std::string (3000, 'a'),
    };
    for (const std::string& asked : refused) {
        std::string address = "untouched";
        CHECK (!webPageAddress (asked, address));
        CHECK_EQUAL (address, "untouched");
    }
}

void leadsToEachPlace ()
{
    CHECK_EQUAL (placeAddress (Origin, WorkspacePlace::Start, Language::German), Origin + "/app/cad?lang=de");
    CHECK_EQUAL (placeAddress (Origin, WorkspacePlace::Start, Language::English), startAddress (Origin, Language::English));
    CHECK_EQUAL (placeAddress (Origin, WorkspacePlace::Installation, Language::German), Origin + InstallationPlace);
    CHECK (isUnderOrigin (Origin, placeAddress (Origin, WorkspacePlace::Installation, Language::English)));
    CHECK_EQUAL (placeAddress (Origin, WorkspacePlace::Lists, Language::German), Origin + "/app/cad?lang=de&task=lists");
    CHECK_EQUAL (placeAddress (Origin, WorkspacePlace::Stamps, Language::English), Origin + "/app/cad?lang=en&task=stamps");
    CHECK_EQUAL (placeAddress (Origin, WorkspacePlace::Check, Language::German), Origin + "/app/cad?lang=de&task=check");
}

void comparesWholeOrigins ()
{
    CHECK (isUnderOrigin (Origin, Origin));
    CHECK (isUnderOrigin (Origin, Origin + "/x"));
    CHECK (!isUnderOrigin (Origin, Origin + ".evil.example/"));
    CHECK (!isUnderOrigin (Origin, Origin + ":8443/"));
    CHECK (!isUnderOrigin (Origin, Origin + "@evil.example/"));
    CHECK (!isUnderOrigin (Origin, "https://evil.example/?" + Origin));
}

}

int main ()
{
    readsOrigins ();
    readsTheInstalledAddress ();
    opensOnlyPathsOfTheWorkspace ();
    handsOnlyWebPagesToTheBrowser ();
    leadsToEachPlace ();
    comparesWholeOrigins ();
    return checks::report ("address");
}
