using System;
using System.Collections.Generic;

namespace PanelSetup
{
    internal static class PolicyChecks
    {
        public static void Register()
        {
            Checks.Add("where IT set nothing, updates come by themselves without delay", () =>
            {
                Checks.Equal(Updates.Automatic, ItPolicy.Defaults.Updates, "updates");
                Checks.Equal(0, ItPolicy.Defaults.DelayDays, "delay");
            });
            Checks.Add("each value of Updates is read", () =>
            {
                Checks.Equal(Updates.Off, Policy("off").Updates, "off");
                Checks.Equal(Updates.Notify, Policy("notify").Updates, "notify");
                Checks.Equal(Updates.Automatic, Policy("automatic").Updates, "automatic");
            });
            Checks.Add("a value not in the contract, or of another type, counts as the default", () =>
            {
                Checks.Equal(Updates.Automatic, Policy("never").Updates, "never");
                Checks.Equal(Updates.Automatic, Policy("Off").Updates, "Off");
                Checks.Equal(Updates.Automatic, ItPolicy.From(new Dictionary<string, object?> { [Contract.UpdatesSetting] = 0 }).Updates, "a number");
                Checks.Equal(0, ItPolicy.From(new Dictionary<string, object?> { [Contract.UpdateDelayDaysSetting] = "30" }).DelayDays, "text for a number");
            });
            Checks.Add("a delay outside its range counts as its nearest end, a DWORD as unsigned", () =>
            {
                Checks.Equal(30, Delay(30).DelayDays, "30");
                Checks.Equal(Contract.UpdateDelayDaysMaximum, Delay(400).DelayDays, "400");
                Checks.Equal(Contract.UpdateDelayDaysMaximum, Delay(-1).DelayDays, "0xFFFFFFFF");
            });
            Checks.Add("a delayed version comes that many days after it was published", () =>
            {
                var published = new DateTime(2026, 12, 24, 22, 0, 0, DateTimeKind.Utc);
                Checks.Equal(published.AddDays(14), Delay(14).TakenFrom(published), "taken from");
                Checks.Equal(true, Delay(14).HoldsBack(published, published.AddDays(13)), "a day early");
                Checks.Equal(false, Delay(14).HoldsBack(published, published.AddDays(14)), "on the day");
            });
            Checks.Add("only a delay IT set holds a release back, so a computer whose clock runs late takes one at once", () =>
            {
                var published = new DateTime(2026, 12, 24, 22, 0, 0, DateTimeKind.Utc);
                Checks.Equal(false, ItPolicy.Defaults.HoldsBack(published, published.AddHours(-3)), "three hours behind");
            });
            Checks.Add("an installer's exit code becomes an outcome and reason of the contract", () =>
            {
                Checks.Equal("installed", Ended.Of(0, true).Outcome, "0");
                Checks.Equal("failed/not_installed", Text(Ended.Of(0, false)), "0 without the version");
                Checks.Equal("installed/tapir_unsuitable", Text(Ended.Of(20, true)), "20");
                Checks.Equal<string?>(null, Ended.Of(Ended.TryLater, false).Outcome, "1618 is tried again");
                Checks.Equal("rolled_back/file_in_use", Text(Ended.Of(6, false)), "6");
                Checks.Equal("failed/timeout", Text(Ended.Of(Ended.TimedOut, false)), "timeout");
                foreach (int code in new[] { 0, 1, 2, 4, 5, 6, 7, 9, 20, 1603, Ended.TimedOut })
                    foreach (bool installed in new[] { true, false })
                    {
                        Ended ended = Ended.Of(code, installed);
                        Checks.That(Array.IndexOf(OutcomeChecks.ContractOutcomes, ended.Outcome) >= 0, code + " gives a known outcome");
                        Checks.That(ended.Reason == null || Array.IndexOf(OutcomeChecks.ContractReasons, ended.Reason) >= 0, code + " gives a known reason");
                    }
            });
        }

        private static ItPolicy Policy(string updates) => ItPolicy.From(new Dictionary<string, object?> { [Contract.UpdatesSetting] = updates });

        private static ItPolicy Delay(int days) => ItPolicy.From(new Dictionary<string, object?> { [Contract.UpdateDelayDaysSetting] = days });

        private static string Text(Ended ended) => ended.Outcome + "/" + ended.Reason;
    }
}
