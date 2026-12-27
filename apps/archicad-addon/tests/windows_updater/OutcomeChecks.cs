using System;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace PanelSetup
{
    internal static class OutcomeChecks
    {
        private static readonly DottedVersion Version = DottedVersion.Parse("0.1.0.148")!;
        private static readonly DateTime Now = new DateTime(2026, 12, 24, 22, 0, 0, DateTimeKind.Utc);

        public static string?[] ContractOutcomes => Listed("outcomes");

        public static string?[] ContractReasons => Listed("reasons");

        public static void Register()
        {
            Checks.Add("an outcome is written exactly as the contract's example of it", () =>
                InBook(file =>
                {
                    OutcomeBook.Open(file).Add(Version, "installed", null, Now);
                    using JsonDocument contract = JsonDocument.Parse(File.ReadAllText(Path.Combine(Checks.Repository, "contracts", "cad-machine-update.json")));
                    string example = contract.RootElement.GetProperty("outcomes").GetProperty("example").GetRawText();
                    Checks.Equal(Compact(example) + "\n", File.ReadAllText(file), "line");
                }));
            Checks.Add("the book keeps its latest lines", () =>
                InBook(file =>
                {
                    OutcomeBook book = OutcomeBook.Open(file);
                    for (int index = 0; index < Contract.OutcomesKept + 5; index++) book.Add(DottedVersion.Parse("0.1.0." + index)!, "staged", null, Now);
                    OutcomeBook read = OutcomeBook.Open(file);
                    Checks.Equal(Contract.OutcomesKept, read.Lines.Count, "lines");
                    Checks.Equal("0.1.0." + (Contract.OutcomesKept + 4), read.Lines.Last().Version, "last");
                }));
            Checks.Add("a line that is not an outcome is passed over", () =>
                InBook(file =>
                {
                    File.WriteAllText(file, "garbage\n{\"version\":\"x\",\"outcome\":\"installed\",\"at\":\"2026-12-24T22:00:00Z\"}\n\n");
                    OutcomeBook book = OutcomeBook.Open(file);
                    Checks.Equal(0, book.Lines.Count, "lines");
                    book.Add(Version, "staged", null, Now);
                    Checks.Equal(1, OutcomeBook.Open(file).Lines.Count, "lines after writing");
                }));
            Checks.Add("each failure doubles the pause before the next try, up to a day", () =>
                InBook(file =>
                {
                    OutcomeBook book = OutcomeBook.Open(file);
                    Checks.Equal(DateTime.MinValue, book.NextTry(Version), "before any failure");
                    book.Add(Version, "failed", "download", Now);
                    Checks.Equal(Now.AddHours(1), book.NextTry(Version).ToUniversalTime(), "after one");
                    book.Add(Version, "rolled_back", "installer", Now);
                    Checks.Equal(Now.AddHours(2), book.NextTry(Version).ToUniversalTime(), "after two");
                    for (int index = 0; index < 8; index++) book.Add(Version, "failed", "installer", Now);
                    Checks.Equal(Now.AddHours(24), book.NextTry(Version).ToUniversalTime(), "after ten");
                    Checks.Equal(DateTime.MinValue, book.NextTry(DottedVersion.Parse("0.1.0.149")!), "another version");
                    book.Add(Version, "installed", null, Now);
                    Checks.Equal(DateTime.MinValue, book.NextTry(Version), "once installed");
                }));
            Checks.Add("a run cut off after it started an installer counts as interrupted", () =>
                InBook(file =>
                {
                    OutcomeBook book = OutcomeBook.Open(file);
                    book.Add(Version, "started", null, Now);
                    OutcomeBook after = OutcomeBook.Open(file);
                    after.SettleInterrupted(Now.AddMinutes(5));
                    Checks.That(after.LastIs(Version, "failed"), "failed");
                    Checks.Equal("interrupted", OutcomeBook.Open(file).Lines.Last().Reason, "reason");
                    after.SettleInterrupted(Now.AddMinutes(6));
                    Checks.Equal(2, OutcomeBook.Open(file).Lines.Count, "settled once");
                }));
            Checks.Add("the contract's outcome file and length are the updater's", () =>
            {
                using JsonDocument contract = JsonDocument.Parse(File.ReadAllText(Path.Combine(Checks.Repository, "contracts", "cad-machine-update.json")));
                Checks.Equal(contract.RootElement.GetProperty("outcomes").GetProperty("kept").GetInt32(), Contract.OutcomesKept, "kept");
                Checks.Equal(contract.RootElement.GetProperty("outcomes").GetProperty("file").GetString(), Contract.OutcomesFile, "file");
            });
        }

        private static void InBook(Action<string> check)
        {
            string folder = Checks.TemporaryFolder();
            try
            {
                check(Path.Combine(folder, "outcomes.jsonl"));
            }
            finally
            {
                Directory.Delete(folder, true);
            }
        }

        private static string Compact(string json)
        {
            using JsonDocument document = JsonDocument.Parse(json);
            return JsonSerializer.Serialize(document.RootElement);
        }

        private static string?[] Listed(string list)
        {
            using JsonDocument contract = JsonDocument.Parse(File.ReadAllText(Path.Combine(Checks.Repository, "contracts", "cad-machine-update.json")));
            return contract.RootElement.GetProperty("outcomes").GetProperty(list).EnumerateArray().Select(one => one.GetString()).ToArray();
        }
    }
}
