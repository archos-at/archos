#include "check.hpp"
#include "connector_session.hpp"
#include "pages.hpp"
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
    bool marks = true;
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
        if (marks) {
            staged.clear ();
        }
        return marks;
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

void holdsBackRepeatedCodes ()
{
    Fixture f;
    CHECK (f.session.connect ("code"));
    CHECK (!f.session.connect ("code"));
    f.host.now += ConnectorSession::QuietMs;
    CHECK (f.session.connect ("code"));
    CHECK (!f.session.connect ("bad code"));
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

void tellsThePageThatArchicadWaitsForTheAnswer ()
{
    Fixture f;
    const std::string connecting = "{\"type\":\"status\",\"state\":\"connecting\"}";
    f.session.connect ("code");
    f.session.connectorSaid (connecting);
    f.host.whileAsking = [&f, &connecting] {
        CHECK (f.shows ("\"state\":\"asking\""));
        f.session.connectorSaid (connecting);
        CHECK (f.shows ("\"state\":\"asking\""));
    };
    f.session.connectorSaid (Confirm);
    CHECK (f.shows ("\"state\":\"connecting\""));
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

void leavesARetryThePersonWasFasterThan ()
{
    FakeHost host;
    host.installed = false;
    ConnectorSession session (host, textsIn (Language::English));
    session.start ();
    host.installed = true;
    session.retryAfterProblem ();
    host.runNext ();
    CHECK_EQUAL (host.launchCount, 1);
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

void forgivesOldCrashesAfterAStableRun ()
{
    Fixture f;
    f.session.connectorExited (1);
    f.host.runNext ();
    f.session.connectorExited (1);
    f.host.runNext ();
    f.host.now += RestartPolicy::StableRunMs;
    f.session.connectorExited (1);
    CHECK_EQUAL (f.host.runNext (), 1000);
}

void reportsAMissingOrUnstartableConnector ()
{
    FakeHost missing;
    missing.installed = false;
    ConnectorSession session (missing, textsIn (Language::German));
    session.start ();
    CHECK_EQUAL (missing.launchCount, 0);
    CHECK (session.status ().find ("Ein Teil der Installation fehlt") != std::string::npos);

    FakeHost broken;
    broken.launches = false;
    ConnectorSession other (broken, textsIn (Language::English));
    other.start ();
    while (broken.launchCount < 6) {
        broken.runNext ();
    }
    CHECK_EQUAL (broken.launchCount, 6);
    CHECK (other.status ().find ("problem") != std::string::npos);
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

void keepsANewConnectorThatSpeaks ()
{
    FakeHost host;
    host.staged = Newer;
    ConnectorSession session (host, textsIn (Language::English));
    session.start ();
    session.connectorSaid (Connected);
    host.runNext ();
    CHECK (host.marked.empty ());
    CHECK_EQUAL (host.launchCount, 1);
    host.now += ShortRunMs;
    session.connectorExited (1);
    CHECK (host.marked.empty ());
    CHECK_EQUAL (host.runNext (), 1000);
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

void fallsBackFromANewConnectorThatCannotStart ()
{
    FakeHost host;
    host.staged = Newer;
    host.launches = false;
    ConnectorSession session (host, textsIn (Language::English));
    session.start ();
    CHECK_EQUAL (host.marked.size (), 1u);
    CHECK_EQUAL (host.marked.at (0).second, "exits");
    CHECK_EQUAL (host.launchCount, 2);
    CHECK_EQUAL (host.runNext (), 1000);
}

void waitsWhenTheMarkCannotBeWritten ()
{
    FakeHost host;
    host.staged = Newer;
    host.marks = false;
    ConnectorSession session (host, textsIn (Language::English));
    session.start ();
    host.runNext ();
    CHECK_EQUAL (host.marked.size (), 1u);
    CHECK_EQUAL (host.launchCount, 1);
    CHECK_EQUAL (host.runNext (), 1000);
    CHECK_EQUAL (host.launchCount, 2);
}

void choosesTheLanguageOfArchicad ()
{
    CHECK (languageOfArchicad ("GER") == Language::German);
    CHECK (languageOfArchicad ("AUT") == Language::German);
    CHECK (languageOfArchicad ("CHE") == Language::German);
    CHECK (languageOfArchicad ("INT") == Language::English);
    CHECK (languageOfArchicad ("") == Language::English);
}

void leavesNoPlaceholderInATextOrPage ()
{
    for (const Language language : { Language::English, Language::German }) {
        const Texts& texts = textsIn (language);
        for (const Theme theme : { Theme::Light, Theme::Dark }) {
            const std::string pages = loadingPage (texts, theme, language) + badAddressPage (texts, theme, language) +
                unreachablePage (texts, theme, language, "https://app.example.com");
            for (const char* const placeholder : { "{productName}", "{surface}", "{ink}", "{quiet}", "{line}", "{scheme}" }) {
                CHECK (pages.find (placeholder) == std::string::npos);
            }
            CHECK (pages.find ("href=\"https://app.example.com/app/cad?lang=" + languageTag (language) + "\"") != std::string::npos);
            CHECK (pages.find (theme == Theme::Dark ? "color-scheme:dark" : "color-scheme:light") != std::string::npos);
        }
        CHECK (texts.connectExplanation.find ('{') == std::string::npos);
    }
}

void asksOnlyWhoIsConnectingAndLeavesCopyingToThePalette ()
{
    const std::string german = textsIn (Language::German).connectExplanation;
    const std::string english = textsIn (Language::English).connectExplanation;
    CHECK (german.find ("Ob es auch in ein Projekt kopiert wird, sehen Sie danach in der Palette (Men\xC3\xBC ") != std::string::npos);
    CHECK (german.find (", sobald klar ist, zu welchem Projekt das Modell geh\xC3\xB6rt. Steht hier nicht Ihr Name, verbinden Sie nicht.") != std::string::npos);
    CHECK (english.find ("Whether it is also copied into a project, you see afterwards in the palette (menu ") != std::string::npos);
    CHECK (english.find (", once it is clear which project the model belongs to.") != std::string::npos);
    CHECK (english.find (" If this is not your name, do not connect.") != std::string::npos);
}

void promisesNoQuestionThatAnEarlierYesLeavesOut ()
{
    for (const char* const promise : { "fragt ", "Hochgeladen wird damit noch nichts", "wenn Sie das Projekt gew\xC3\xA4hlt haben", "eigene Frage", "kommt sp\xC3\xA4ter" }) {
        CHECK (textsIn (Language::German).connectExplanation.find (promise) == std::string::npos);
    }
    for (const char* const promise : { "asks you", "Nothing is uploaded yet", "once you have chosen the project", "separate question", "comes later" }) {
        CHECK (textsIn (Language::English).connectExplanation.find (promise) == std::string::npos);
    }
}

void saysTheDialogIsNotThePalette ()
{
    CHECK (textsIn (Language::German).connectExplanation.find ("hier in der Palette") == std::string::npos);
    CHECK (textsIn (Language::English).connectExplanation.find ("here in the palette") == std::string::npos);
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

void agreesToNoUploadWithTheSamePress ()
{
    for (const Language language : { Language::English, Language::German }) {
        const Texts& texts = textsIn (language);
        for (const char* const upload : { "uploads each", "zwei Minuten", "two minutes", "l\xC3\xA4" "dt " }) {
            CHECK (texts.connectExplanation.find (upload) == std::string::npos);
        }
    }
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
    holdsBackRepeatedCodes ();
    asksOneQuestionAtATime ();
    tellsThePageThatArchicadWaitsForTheAnswer ();
    forgetsAnAnswerForAConnectorThatStopped ();
    restartsWithGrowingDelaysAndGivesUp ();
    comesBackByItselfAfterGivingUp ();
    leavesARetryThePersonWasFasterThan ();
    tellsWhichProjectThisArchicadHasOpen ();
    forgivesOldCrashesAfterAStableRun ();
    reportsAMissingOrUnstartableConnector ();
    startsTheNewerConnectorAtOnceWhenAsked ();
    fallsBackAtOnceFromANewConnectorThatSaysNothing ();
    keepsANewConnectorThatSpeaks ();
    fallsBackFromANewConnectorThatKeepsStopping ();
    fallsBackFromANewConnectorThatCannotStart ();
    waitsWhenTheMarkCannotBeWritten ();
    choosesTheLanguageOfArchicad ();
    asksOnlyWhoIsConnectingAndLeavesCopyingToThePalette ();
    promisesNoQuestionThatAnEarlierYesLeavesOut ();
    saysTheDialogIsNotThePalette ();
    tellsWhatITSetEvenWithoutAConnector ();
    agreesToNoUploadWithTheSamePress ();
    leavesNoPlaceholderInATextOrPage ();
    showsNamesOnOneLine ();
    return checks::report ("session");
}
