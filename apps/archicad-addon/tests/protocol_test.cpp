#include "check.hpp"
#include "connector_messages.hpp"
#include "connector_versions.hpp"
#include "contract_examples.hpp"
#include "json_object.hpp"
#include "line_reader.hpp"
#include "pipe.hpp"

using namespace workspace_panel;

namespace {

bool sameLine (const std::string& line, const std::string& example)
{
    JsonObject sent;
    JsonObject documented;
    if (!parseJsonObject (line, sent) || !parseJsonObject (example, documented)) {
        return false;
    }
    documented.erase ("note");
    if (sent.size () != documented.size ()) {
        return false;
    }
    for (const auto& member : documented) {
        const auto found = sent.find (member.first);
        if (found == sent.end () || found->second.kind != member.second.kind || found->second.text != member.second.text ||
            found->second.truth != member.second.truth) {
            return false;
        }
    }
    return line.find ('\n') == std::string::npos;
}

void sendsWhatTheContractDocuments ()
{
    CHECK (sameLine (enrollLine ("the one-time code, opaque"), contract::enroll));
    CHECK (sameLine (confirmedLine (true), contract::confirmed));
    CHECK (sameLine (quitLine (), contract::quit));
}

void readsWhatTheContractDocuments ()
{
    const ConnectorMessage status = readConnectorLine (contract::status);
    CHECK (status.kind == ConnectorMessage::Kind::Status);
    CHECK (status.status.state == ConnectorState::Connected);
    CHECK_EQUAL (status.status.personName.text, "Anna Berger");
    CHECK_EQUAL (status.status.projectName.text, "Lindengasse 12");
    CHECK (!status.status.message.present);
    CHECK (sameLine (statusLine (status.status), contract::status));

    const ConnectorMessage confirm = readConnectorLine (contract::confirm);
    CHECK (confirm.kind == ConnectorMessage::Kind::Confirm);
    CHECK_EQUAL (confirm.personName, "Anna Berger");
    CHECK_EQUAL (confirm.organizationName, "Berger Architekten");
}

void knowsEveryStateOfTheContract ()
{
    for (const std::string state : contract::states) {
        const ConnectorMessage message = readConnectorLine ("{\"type\":\"status\",\"state\":\"" + state + "\"}");
        CHECK (message.kind == ConnectorMessage::Kind::Status);
        CHECK (statusLine (message.status).find ("\"state\":\"" + state + "\"") != std::string::npos);
    }
}

void refusesOtherLines ()
{
    const char* const lines[] = {
        "", "null", "[]", "{", "{}", "{\"type\":\"status\"}", "{\"type\":\"status\",\"state\":\"happy\"}", "{\"type\":\"other\"}",
        "{\"type\":\"status\",\"state\":\"asking\"}",
        "{\"type\":\"confirm\",\"personName\":\"A\"}", "{\"type\":\"confirm\",\"personName\":\"\",\"organizationName\":\"B\"}",
        "{\"type\":\"status\",\"state\":\"connected\"} x", "{\"type\":\"status\",\"state\":\"connected\",}",
        "{\"type\":\"status\",\"state\":\"connected\",\"personName\":\"\xFF\"}", "\xEF\xBB\xBF{\"type\":\"status\",\"state\":\"connected\"}",
        "{\"type\":\"status\",\"state\":\"connected\",\"n\":1.}", "{\"type\":\"status\",\"state\":\"connected\",\"personName\":\"\\ud800\"}",
    };
    for (const char* const line : lines) {
        CHECK (readConnectorLine (line).kind == ConnectorMessage::Kind::Unreadable);
    }
    const std::string whole = "{\"type\":\"status\",\"state\":\"connected\"}";
    CHECK (readConnectorLine (whole).kind == ConnectorMessage::Kind::Status);
    CHECK (readConnectorLine (whole + '\0' + "x").kind == ConnectorMessage::Kind::Unreadable);
    std::string deep = "{\"type\":\"status\",\"state\":\"connected\",\"x\":";
    CHECK (readConnectorLine (deep + std::string (100000, '[')).kind == ConnectorMessage::Kind::Unreadable);
}

void passesOnlyKnownMembersToThePage ()
{
    const std::string line = "{\"type\":\"status\",\"state\":\"connected\",\"token\":\"secret\",\"later\":{\"a\":[1,-2.5e+3,true,null]},"
        "\"personName\":\"J\\u00f6rg \\ud83c\\udfe0 \\\"x\\\"\\n\"}";
    const std::string shown = statusLine (readConnectorLine (line).status);
    CHECK (shown.find ("secret") == std::string::npos);
    CHECK_EQUAL (shown, "{\"type\":\"status\",\"state\":\"connected\",\"personName\":\"J\xC3\xB6rg \xF0\x9F\x8F\xA0 \\\"x\\\"\\n\","
        "\"organizationName\":null,\"projectName\":null,\"message\":null,\"reason\":null}");
}

void passesOnTheTelemetryItsITSetAndNothingElse ()
{
    const std::string line = "{\"type\":\"status\",\"state\":\"connected\",\"telemetry\":\"errors\"}";
    CHECK_EQUAL (statusLine (readConnectorLine (line).status), "{\"type\":\"status\",\"state\":\"connected\",\"personName\":null,"
        "\"organizationName\":null,\"projectName\":null,\"message\":null,\"reason\":null,\"telemetry\":\"errors\"}");
    for (const char* const said : { "\"everything\"", "1", "null", "\"\"" }) {
        const std::string other = std::string ("{\"type\":\"status\",\"state\":\"connected\",\"telemetry\":") + said + "}";
        CHECK (statusLine (readConnectorLine (other).status).find ("telemetry") == std::string::npos);
    }
}

void acceptsOnlyPlainCodes ()
{
    CHECK (isUsableCode ("Ab3-_.~+/="));
    CHECK (!isUsableCode (""));
    CHECK (!isUsableCode ("a b"));
    CHECK (!isUsableCode ("a\n{\"type\":\"leave\"}"));
    CHECK (!isUsableCode (std::string (5000, 'a')));
}

void startsTheConnectorAsTheContractSays ()
{
    std::vector<std::string> documented;
    for (const std::string argument : contract::startArguments) {
        if (argument == "{workspace}") {
            documented.push_back ("https://app.example.com");
        } else if (argument == "{pipe}") {
            documented.push_back (std::to_string (PipeVersion));
        } else {
            documented.push_back (argument);
        }
    }
    CHECK (connectorArguments ("https://app.example.com", PipeVersion) == documented);
}

void splitsLinesAcrossReads ()
{
    LineReader reader;
    CHECK_EQUAL (reader.append ("{\"a\"", 4).size (), 0u);
    const std::vector<std::string> lines = reader.append (":1}\r\n\n{}\nrest", 13);
    CHECK_EQUAL (lines.size (), 2u);
    CHECK_EQUAL (lines[0], "{\"a\":1}");
    CHECK_EQUAL (lines[1], "{}");

    LineReader flooded;
    const std::string flood (LineReader::LongestLine + 10, 'x');
    CHECK_EQUAL (flooded.append (flood.data (), flood.size ()).size (), 0u);
    const std::vector<std::string> after = flooded.append ("tail\nnext\n", 10);
    CHECK_EQUAL (after.size (), 1u);
    CHECK_EQUAL (after[0], "next");
}

}

int main ()
{
    sendsWhatTheContractDocuments ();
    readsWhatTheContractDocuments ();
    knowsEveryStateOfTheContract ();
    refusesOtherLines ();
    passesOnlyKnownMembersToThePage ();
    passesOnTheTelemetryItsITSetAndNothingElse ();
    acceptsOnlyPlainCodes ();
    splitsLinesAcrossReads ();
    startsTheConnectorAsTheContractSays ();
    return checks::report ("protocol");
}
