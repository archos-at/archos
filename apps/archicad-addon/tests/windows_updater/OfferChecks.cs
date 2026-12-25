using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;

namespace PanelSetup
{
    internal static class OfferChecks
    {
        private static readonly DottedVersion Installed = DottedVersion.Parse("0.1.0.147")!;

        /// <summary>An offer the release helper of the tests made with openssl, for a build that pins its key.</summary>
        public static void RegisterMade(string file) =>
            Checks.Add("an offer signed with openssl, as the release workflow signs, holds", () =>
            {
                OfferData offer = Json.Read<OfferData>(File.ReadAllBytes(file))!;
                Checks.That(Offers.Best(new[] { offer }, Releases.Pinned, DottedVersion.Parse("0.0.0.1")!, "windows") != null, "the offer is taken");
            });

        public static void Register()
        {
            Checks.Add("the latest release later than the installed one is taken", () =>
            {
                using var releases = new SignedReleases();
                Offer? best = Offers.Best(new[] { releases.Offer("0.1.0.148"), releases.Offer("0.1.0.150"), releases.Offer("0.1.0.149") }, releases.Keys, Installed, "windows");
                Checks.Equal("0.1.0.150", best?.Manifest.Version.Text, "taken");
                Checks.Equal("https://downloads.example.com/installer.exe", best?.Installer.AbsoluteUri, "address");
            });
            Checks.Add("the installed version and older ones are not offers", () =>
            {
                using var releases = new SignedReleases();
                Checks.Equal<Offer?>(null, Offers.Best(new[] { releases.Offer("0.1.0.147"), releases.Offer("0.1.0.146"), releases.Offer("0.1") }, releases.Keys, Installed, "windows"), "taken");
            });
            Checks.Add("a version any offer calls withdrawn is passed over", () =>
            {
                using var releases = new SignedReleases();
                Offer? best = Offers.Best(new[] { releases.Offer("0.1.0.150"), releases.Offer("0.1.0.148", withdrawn: new[] { "0.1.0.150", "nonsense" }) }, releases.Keys, Installed, "windows");
                Checks.Equal("0.1.0.148", best?.Manifest.Version.Text, "taken");
            });
            Checks.Add("only an https address without credentials is fetched", () =>
            {
                using var releases = new SignedReleases();
                foreach (string address in new[] { "http://downloads.example.com/installer.exe", "file:///C:/installer.exe", "\\\\server\\share\\installer.exe", "https://person:secret@downloads.example.com/installer.exe", "installer.exe", "" })
                    Checks.Equal<Offer?>(null, Offers.Best(new[] { releases.Offer("0.1.0.150", address) }, releases.Keys, Installed, "windows"), address);
            });
            Checks.Add("an offer that cannot be verified does not hide one that can", () =>
            {
                using var releases = new SignedReleases();
                using var stranger = new SignedReleases();
                OfferData forged = stranger.Offer("0.1.0.160");
                OfferData empty = new OfferData { Installer = "https://downloads.example.com/installer.exe" };
                Offer? best = Offers.Best(new[] { forged, empty, releases.Offer("0.1.0.150") }, releases.Keys, Installed, "windows");
                Checks.Equal("0.1.0.150", best?.Manifest.Version.Text, "taken");
            });
            Checks.Add("offers are read from the folder only when small, recent and whole", () =>
            {
                using var releases = new SignedReleases();
                string folder = Checks.TemporaryFolder();
                try
                {
                    DateTime now = DateTime.UtcNow;
                    File.WriteAllBytes(Path.Combine(folder, "fresh.json"), Json.Write(releases.Offer("0.1.0.150")));
                    File.WriteAllBytes(Path.Combine(folder, "stale.json"), Json.Write(releases.Offer("0.1.0.151")));
                    File.SetLastWriteTimeUtc(Path.Combine(folder, "stale.json"), now.AddDays(-Contract.OfferFreshDays - 1));
                    File.WriteAllText(Path.Combine(folder, "large.json"), "{\"installer\":\"" + new string('a', Contract.OfferMaxBytes) + "\"}");
                    File.WriteAllText(Path.Combine(folder, "broken.json"), "{\"release\":");
                    File.WriteAllBytes(Path.Combine(folder, "other.txt"), Json.Write(releases.Offer("0.1.0.152")));
                    Directory.CreateDirectory(Path.Combine(folder, "folder.json"));
                    OfferData[] read = Offers.Read(folder, now).ToArray();
                    Checks.Equal(1, read.Length, "offers read");
                    Checks.Equal("0.1.0.150", Offers.Best(read, releases.Keys, Installed, "windows")?.Manifest.Version.Text, "taken");
                }
                finally
                {
                    Directory.Delete(folder, true);
                }
            });
            Checks.Add("a folder that cannot be read has no offers", () =>
                Checks.Equal(0, Offers.Read(Path.Combine(Path.GetTempPath(), "updater-checks-" + Guid.NewGuid().ToString("N")), DateTime.UtcNow).Count(), "offers"));
            Checks.Add("the contract's example offer is read as the updater reads offers", () =>
            {
                using JsonDocument contract = JsonDocument.Parse(File.ReadAllText(Path.Combine(Checks.Repository, "contracts", "cad-machine-update.json")));
                JsonElement example = contract.RootElement.GetProperty("offer").GetProperty("example");
                OfferData offer = Json.Read<OfferData>(Encoding.UTF8.GetBytes(example.GetRawText()))!;
                Checks.Equal(example.GetProperty("installer").GetString(), offer.Installer, "installer");
                Checks.Equal(example.GetProperty("release").GetProperty("keyId").GetString(), offer.Release?.KeyId, "keyId");
                Checks.Equal("0.1.0.145", offer.Withdrawn?.Single(), "withdrawn");
                Checks.Equal(Contract.OfferMaxBytes, contract.RootElement.GetProperty("offer").GetProperty("maxBytes").GetInt32(), "maxBytes");
            });
        }
    }
}
