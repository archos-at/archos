#include "check.hpp"
#include "connector_session.hpp"
#include "texts.hpp"
#include "pipe.hpp"

#include <vector>

using namespace workspace_panel;

namespace {

const std::string Confirm = "{\"type\":\"confirm\",\"personName\":\"Anna\\nBerger\",\"organizationName\":\"Berger\"}";
const std::string Connected = "{\"type\":\"status\",\"state\":\"connected\",\"personName\":\"Anna\"}";

class FakeHost final : public SessionHost {
public:
    bool installed = true;
    bool launches = true;
    bool answer = true;
    int launchCount = 0;
    std::int64_t now = 0;
    std::vector<std::string> written;
    std::vector<Question> asked;
    std::vector<std::pair<std::int64_t, std::function<void ()>>> later;
    std::function<void ()> whileAsking;
    std::string staged;
    std::vector<std::pair<std::string, std::string>> marked;

    bool connectorInstalled () override { return installed; }
    Launch launchConnector () override
    {
        ++launchCount;
        Launch launch;
        launch.started = launches;
        launch.stagedVersion = staged;
        return launch;
    }
    bool markBad (const std::string& version, const std::string& reason) override
    {
        marked.emplace_back (version, reason);
        staged.clear ();
        return true;
    }
    void writeToConnector (const std::string& line) override { written.push_back (line); }
    bool ask (const Question& question) override
    {
        asked.push_back (question);
        if (whileAsking) {
            whileAsking ();
        }
        return answer;
    }
    void runLater (std::int64_t delayMs, std::function<void ()> task) override { later.emplace_back (delayMs, task); }
    std::int64_t nowMs () override { return now; }
    std::string itSet = "on";
    std::string machineTelemetry () override { return itSet; }

    std::int64_t runNext ()
    {
        const auto next = later.front ();
        later.erase (later.begin ());
        now += next.first;
        next.second ();
        return next.first;
    }
};

struct Fixture {
    FakeHost host;
    ConnectorSession session { host, textsIn (Language::English) };

    Fixture () { session.start (); }
    bool shows (const std::string& part) const { return session.status ().find (part) != std::string::npos; }
};

void connectsOnlyAfterTheDialog ()
{
    Fixture f;
    CHECK (f.shows ("\"state\":\"starting\""));
    CHECK (f.session.connect ("code-1"));
    CHECK_EQUAL (f.host.written.back (), "{\"type\":\"enroll\",\"code\":\"code-1\"}");
    CHECK (f.host.asked.empty ());
    f.session.connectorSaid (Confirm);
    CHECK_EQUAL (f.host.asked.size (), 1u);
    CHECK_EQUAL (f.host.asked[0].question, "Are you Anna Berger, Berger?");
    CHECK_EQUAL (f.host.written.back (), confirmedLine (true));
    f.session.connectorSaid (Connected);
    CHECK (f.shows ("\"state\":\"connected\""));
}

void refusesAConfirmNobodyAskedFor ()
{
    Fixture f;
    f.session.connectorSaid (Confirm);
    CHECK (f.host.asked.empty ());
    CHECK_EQUAL (f.host.written.back (), confirmedLine (false));
}

void tellsTheConnectorAboutANo ()
{
    Fixture f;
    f.host.answer = false;
    f.session.connect ("code");
    f.session.connectorSaid (Confirm);
    CHECK_EQUAL (f.host.written.back (), confirmedLine (false));
    CHECK (!f.session.connect ("code-2"));
    f.host.now += ConnectorSession::QuietMs;
    CHECK (f.session.connect ("code-2"));
}

void asksOneQuestionAtATime ()
{
    Fixture f;
    f.session.connect ("code");
    f.host.whileAsking = [&f] {
        CHECK (!f.session.connect ("code"));
        f.session.connectorSaid (Confirm);
        CHECK_EQUAL (f.host.written.back (), confirmedLine (false));
    };
    f.session.connectorSaid (Confirm);
    CHECK_EQUAL (f.host.asked.size (), 1u);
    CHECK_EQUAL (f.host.written.back (), confirmedLine (true));
}

void forgetsAnAnswerForAConnectorThatStopped ()
{
    Fixture f;
    f.session.connect ("code");
    f.host.whileAsking = [&f] {
        f.session.connectorExited (1);
        f.host.runNext ();
    };
    const std::size_t before = f.host.written.size ();
    f.session.connectorSaid (Confirm);
    CHECK_EQUAL (f.host.written.size (), before);
    CHECK_EQUAL (f.host.launchCount, 2);
}

void restartsWithGrowingDelaysAndGivesUp ()
{
    Fixture f;
    for (std::int64_t expected = 1000; expected <= 16000; expected *= 2) {
        f.session.connectorExited (1);
        CHECK (f.shows ("\"state\":\"starting\""));
        CHECK_EQUAL (f.host.runNext (), expected);
    }
    f.session.connectorExited (1);
    CHECK_EQUAL (f.host.later.size (), 1u);
    CHECK (f.shows ("\"state\":\"problem\""));
    CHECK (f.shows ("\"reason\":\"connector_stopped\""));
    CHECK (f.shows ("stopped several times"));
    CHECK_EQUAL (f.host.launchCount, 6);
    CHECK (!f.session.connect ("code"));

    f.session.retryAfterProblem ();
    CHECK_EQUAL (f.host.launchCount, 7);
    f.host.later.clear ();
    f.session.connectorExited (1);
    CHECK_EQUAL (f.host.runNext (), 1000);
}

void comesBackByItselfAfterGivingUp ()
{
    FakeHost host;
    host.installed = false;
    ConnectorSession session (host, textsIn (Language::English));
    session.start ();
    CHECK (session.status ().find ("\"reason\":\"connector_missing\"") != std::string::npos);
    CHECK_EQUAL (host.runNext (), ConnectorSession::RetryMs + 0);
    CHECK_EQUAL (host.launchCount, 0);
    host.installed = true;
    host.runNext ();
    CHECK_EQUAL (host.launchCount, 1);
    CHECK (session.status ().find ("\"state\":\"starting\"") != std::string::npos);
}

void tellsWhichProjectThisArchicadHasOpen ()
{
    Fixture f;
    CHECK (!f.shows ("openProject"));
    f.session.projectShown ("C:\\Projekte\\Lindengasse 12.pln");
    CHECK (f.shows ("\"openProject\":\"Lindengasse 12\""));
    f.session.connectorSaid (Connected);
    CHECK (f.shows ("\"openProject\":\"Lindengasse 12\""));
    f.session.projectShown ("");
    CHECK (f.shows ("\"openProject\":\"\""));
}

const std::string Newer = "0.1.0.149";

void startsTheNewerConnectorAtOnceWhenAsked ()
{
    Fixture f;
    f.session.connectorExited (NewerConnectorExit);
    CHECK_EQUAL (f.host.launchCount, 2);
    CHECK (f.host.later.empty ());
    CHECK (f.shows ("\"state\":\"starting\""));
    f.session.connectorExited (NewerConnectorExit);
    f.session.connectorExited (NewerConnectorExit);
    CHECK_EQUAL (f.host.launchCount, 4);
    f.session.connectorExited (NewerConnectorExit);
    CHECK_EQUAL (f.host.launchCount, 4);
    CHECK_EQUAL (f.host.runNext (), 1000);
    CHECK_EQUAL (f.host.launchCount, 5);
    CHECK (f.host.marked.empty ());
}

void fallsBackAtOnceFromANewConnectorThatSaysNothing ()
{
    FakeHost host;
    host.staged = Newer;
    ConnectorSession session (host, textsIn (Language::English));
    session.start ();
    CHECK_EQUAL (host.later.size (), 1u);
    CHECK_EQUAL (host.runNext (), FirstStatusMs + 0);
    CHECK_EQUAL (host.marked.size (), 1u);
    CHECK_EQUAL (host.marked.at (0).first, Newer);
    CHECK_EQUAL (host.marked.at (0).second, "no_status");
    CHECK_EQUAL (host.launchCount, 2);
    CHECK (host.later.empty ());
}

void fallsBackFromANewConnectorThatKeepsStopping ()
{
    FakeHost host;
    host.staged = Newer;
    ConnectorSession session (host, textsIn (Language::English));
    session.start ();
    session.connectorSaid (Connected);
    host.runNext ();
    session.connectorExited (1);
    CHECK (host.marked.empty ());
    CHECK_EQUAL (host.runNext (), 1000);
    CHECK_EQUAL (host.launchCount, 2);
    session.connectorSaid (Connected);
    host.now += 5000;
    session.connectorExited (1);
    CHECK_EQUAL (host.marked.size (), 1u);
    CHECK_EQUAL (host.marked.at (0).second, "exits");
    CHECK_EQUAL (host.launchCount, 3);
    CHECK (host.staged.empty ());
}

void asksOnlyWhoIsConnectingAndLeavesCopyingToThePalette ()
{
    const std::string german = textsIn (Language::German).connectExplanation;
    const std::string english = textsIn (Language::English).connectExplanation;
    CHECK (german.find ("kommt eine Kopie erst, wenn Sie in der Palette (Men\xC3\xBC ") != std::string::npos);
    CHECK (german.find (") zustimmen. Steht hier nicht Ihr Name, verbinden Sie nicht.") != std::string::npos);
    CHECK (english.find ("A copy goes into a project in ") != std::string::npos);
    CHECK (english.find (" only once you agree to it in the palette (menu ") != std::string::npos);
    CHECK (english.find (" If this is not your name, do not connect.") != std::string::npos);
}

void tellsWhatITSetEvenWithoutAConnector ()
{
    FakeHost missing;
    missing.installed = false;
    missing.itSet = "off";
    ConnectorSession session (missing, textsIn (Language::English));
    session.start ();
    CHECK (session.status ().find ("\"reason\":\"connector_missing\",\"telemetry\":\"off\"") != std::string::npos);
    missing.itSet = "errors";
    missing.runNext ();
    CHECK (session.status ().find ("\"telemetry\":\"errors\"") != std::string::npos);

    Fixture f;
    CHECK (f.shows ("\"state\":\"starting\""));
    CHECK (f.shows ("\"telemetry\":\"on\""));
    f.session.connectorSaid ("{\"type\":\"status\",\"state\":\"connected\",\"telemetry\":\"errors\"}");
    CHECK (f.shows ("\"telemetry\":\"errors\""));
    f.session.connectorSaid (Connected);
    CHECK (f.shows ("\"telemetry\":\"on\""));
}

void showsNamesOnOneLine ()
{
    CHECK_EQUAL (singleLineName ("Anna\r\nBerger"), "Anna  Berger");
    CHECK_EQUAL (singleLineName ("a\xE2\x80\xAE" "b\xE2\x80\x8B" "c"), "abc");
    CHECK_EQUAL (singleLineName ("J\xC3\xB6rg \xE2\x80\x93 B\xC3\xBCro"), "J\xC3\xB6rg \xE2\x80\x93 B\xC3\xBCro");
    CHECK_EQUAL (singleLineName (std::string (200, 'x')), std::string (80, 'x') + "\xE2\x80\xA6");
}

}

int main ()
{
    connectsOnlyAfterTheDialog ();
    refusesAConfirmNobodyAskedFor ();
    tellsTheConnectorAboutANo ();
    asksOneQuestionAtATime ();
    forgetsAnAnswerForAConnectorThatStopped ();
    restartsWithGrowingDelaysAndGivesUp ();
    comesBackByItselfAfterGivingUp ();
    tellsWhichProjectThisArchicadHasOpen ();
    startsTheNewerConnectorAtOnceWhenAsked ();
    fallsBackAtOnceFromANewConnectorThatSaysNothing ();
    fallsBackFromANewConnectorThatKeepsStopping ();
    asksOnlyWhoIsConnectingAndLeavesCopyingToThePalette ();
    tellsWhatITSetEvenWithoutAConnector ();
    showsNamesOnOneLine ();
    return checks::report ("session");
}
