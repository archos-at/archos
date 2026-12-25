#include "check.hpp"
#include "connector_versions.hpp"
#include "json_object.hpp"

using namespace workspace_panel;

namespace {

std::string verified (const std::string& version, int pipe)
{
    return "{\"version\":\"" + version + "\",\"sha256\":\"" + std::string (64, 'a') + "\",\"addonPipe\":" + std::to_string (pipe) + "}";
}

StagedFolder folder (const std::string& name, int pipe = 1, bool bad = false)
{
    StagedFolder staged;
    staged.name = name;
    staged.verified = verified (name, pipe);
    staged.bad = bad;
    return staged;
}

void readsOnlyDottedNumbers ()
{
    CHECK (isDottedVersion ("0.1.0.148"));
    CHECK (isDottedVersion ("2.0"));
    CHECK (!isDottedVersion ("7"));
    CHECK (!isDottedVersion ("0.1.0.148.partial"));
    CHECK (!isDottedVersion ("0.1.0.148.1"));
    CHECK (!isDottedVersion ("0.1..148"));
    CHECK (!isDottedVersion ("../0.1"));
    CHECK (!isDottedVersion ("0.1.0.1234567890"));
    CHECK (!isDottedVersion (""));
}

void comparesVersionsPartByPart ()
{
    CHECK (isLaterVersion ("0.1.0.149", "0.1.0.148"));
    CHECK (isLaterVersion ("0.1.0.1000", "0.1.0.999"));
    CHECK (isLaterVersion ("0.2.0.1", "0.1.0.999"));
    CHECK (!isLaterVersion ("0.1.0.148", "0.1.0.148"));
    CHECK (!isLaterVersion ("0.1.0.147", "0.1.0.148"));
    CHECK (isLaterVersion ("0.1.0.1", "0.1.0"));
}

void namesTheInstalledBuild ()
{
    CHECK_EQUAL (versionOfBuild ("0.1.0", "148\n"), "0.1.0.148");
    CHECK_EQUAL (versionOfBuild ("0.1.0", " 0148 \r\n"), "0.1.0.148");
    CHECK_EQUAL (versionOfBuild ("0.1.0", ""), "0.1.0.0");
    CHECK_EQUAL (versionOfBuild ("0.1.0", "14x8"), "0.1.0.0");
}

void trustsOnlyWhatWasVerifiedForThisVersionAndPipe ()
{
    CHECK (isVerifiedFor (verified ("0.1.0.149", 1), "0.1.0.149", 1));
    CHECK (!isVerifiedFor (verified ("0.1.0.150", 1), "0.1.0.149", 1));
    CHECK (!isVerifiedFor (verified ("0.1.0.149", 2), "0.1.0.149", 1));
    CHECK (!isVerifiedFor ("{\"version\":\"0.1.0.149\",\"addonPipe\":\"1\"}", "0.1.0.149", 1));
    CHECK (!isVerifiedFor ("", "0.1.0.149", 1));
    CHECK (!isVerifiedFor ("[1]", "0.1.0.149", 1));
}

void choosesTheNewestHealthyVersion ()
{
    const std::string installed = "0.1.0.148";
    CHECK_EQUAL (newestHealthy ({}, installed, 1), "");
    CHECK_EQUAL (newestHealthy ({ folder ("0.1.0.147"), folder ("0.1.0.148") }, installed, 1), "");
    CHECK_EQUAL (newestHealthy ({ folder ("0.1.0.149"), folder ("0.1.0.151"), folder ("0.1.0.150") }, installed, 1), "0.1.0.151");
    CHECK_EQUAL (newestHealthy ({ folder ("0.1.0.149"), folder ("0.1.0.151", 1, true) }, installed, 1), "0.1.0.149");
    CHECK_EQUAL (newestHealthy ({ folder ("0.1.0.149"), folder ("0.1.0.151", 2) }, installed, 1), "0.1.0.149");
    StagedFolder unfinished = folder ("0.1.0.152");
    unfinished.name += ".partial";
    StagedFolder unverified = folder ("0.1.0.153");
    unverified.verified.clear ();
    CHECK_EQUAL (newestHealthy ({ folder ("0.1.0.149"), unfinished, unverified }, installed, 1), "0.1.0.149");
}

void marksABadVersionAsTheContractSays ()
{
    JsonObject mark;
    CHECK (parseJsonObject (badMark ("no_status", "2026-12-24T22:00:00Z"), mark));
    CHECK_EQUAL (mark.size (), 2u);
    CHECK_EQUAL (mark["reason"].text, "no_status");
    CHECK_EQUAL (mark["markedAt"].text, "2026-12-24T22:00:00Z");
}

}

int main ()
{
    readsOnlyDottedNumbers ();
    comparesVersionsPartByPart ();
    namesTheInstalledBuild ();
    trustsOnlyWhatWasVerifiedForThisVersionAndPipe ();
    choosesTheNewestHealthyVersion ();
    marksABadVersionAsTheContractSays ();
    return checks::report ("versions");
}
