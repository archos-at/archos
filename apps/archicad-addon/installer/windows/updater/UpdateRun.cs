using System;
using System.IO;

namespace PanelSetup
{
    /// <summary>
    /// One run: what IT allows, the latest release a person's connector offers that this computer can verify, its installer
    /// fetched and checked, and the whole installer run quietly once no Archicad is open.
    /// </summary>
    internal sealed class UpdateRun
    {
        public const string System = "windows";
        private static readonly TimeSpan Grace = TimeSpan.FromMinutes(2);

        public void Once()
        {
            DateTime now = DateTime.UtcNow;
            OutcomeBook book = OutcomeBook.Open(MachinePlaces.Outcomes);
            book.SettleInterrupted(now);
            ItPolicy policy = ItPolicy.Read();
            if (policy.Updates != Updates.Automatic)
            {
                Log.Write("IT set updates to " + policy.Updates.ToString().ToLowerInvariant() + ", so nothing is installed by itself");
                Download.Clean(MachinePlaces.Downloads, null);
                return;
            }
            DottedVersion? installed = DottedVersion.Parse(InstalledProgram.Version);
            if (installed == null)
            {
                Log.Write("Nothing is installed that could be updated");
                return;
            }
            Offer? offer = Offers.Best(Offers.Read(MachinePlaces.Offers, now), Releases.Pinned, installed, System);
            if (offer == null)
            {
                Log.Write("No release later than " + installed + " is offered");
                Download.Clean(MachinePlaces.Downloads, null);
                return;
            }
            DottedVersion version = offer.Manifest.Version;
            DateTime allowed = policy.TakenFrom(offer.Manifest.PublishedAt);
            DateTime again = book.NextTry(version);
            if (policy.HoldsBack(offer.Manifest.PublishedAt, now)) Log.Write(version + " comes to this computer from " + allowed.ToString("u") + ", as IT set");
            else if (now < again) Log.Write(version + " is tried again from " + again.ToString("u"));
            else Take(offer, installed, book);
        }

        private static void Take(Offer offer, DottedVersion installed, OutcomeBook book)
        {
            DottedVersion version = offer.Manifest.Version;
            Log.Write("Taking " + version + " over " + installed + " from " + offer.Installer.Host);
            string installer;
            try
            {
                installer = Download.Fetch(offer.Installer, offer.Manifest.Installer, MachinePlaces.Downloads);
                Download.Clean(MachinePlaces.Downloads, installer);
            }
            catch (NotTaken why)
            {
                Log.Write(why.Message);
                book.Add(version, "failed", why.Reason, DateTime.UtcNow);
                return;
            }
            var held = new FileStream(installer, FileMode.Open, FileAccess.Read, FileShare.Read);
            string? reason = Refusal(installer, offer.Manifest.Installer);
            if (reason != null || !InstallerRun.WaitUntilFree(Grace))
            {
                held.Dispose();
                if (reason != null) File.Delete(installer);
                if (reason != null) book.Add(version, "failed", reason, DateTime.UtcNow);
                else if (!book.LastIs(version, "staged")) book.Add(version, "staged", null, DateTime.UtcNow);
                return;
            }
            book.Add(version, "started", null, DateTime.UtcNow);
            int code = InstallerRun.Run(installer, held, MachinePlaces.SetupLog);
            DottedVersion? now = DottedVersion.Parse(InstalledProgram.Version);
            Ended ended = Ended.Of(code, now != null && now.CompareTo(version) == 0);
            Log.Write("The installer ended with " + code + "; installed now: " + (now?.Text ?? "nothing"));
            book.Add(version, ended.Outcome ?? "staged", ended.Reason, DateTime.UtcNow);
            if (ended.Outcome != null) File.Delete(installer);
        }

        /// <summary>Checked again on the file that is about to run, which nobody can change any more.</summary>
        private static string? Refusal(string installer, Artifact expected)
        {
            if (!Download.Matches(installer, expected)) return "checksum";
            string? publisher = Publisher.Remembered;
            if (publisher == null) return null;
            string? signer = Publisher.Of(installer);
            if (signer == publisher) return null;
            Log.Write("Signed by " + (signer ?? "nobody Windows trusts") + ", not by " + publisher);
            return "publisher";
        }
    }
}
