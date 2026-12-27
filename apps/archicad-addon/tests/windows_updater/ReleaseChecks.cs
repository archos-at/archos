using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;

namespace PanelSetup
{
    internal static class ReleaseChecks
    {
        public static void Register()
        {
            Checks.Add("a release signed with a pinned key is believed", () =>
            {
                using var releases = new SignedReleases();
                Manifest manifest = Releases.Verify(releases.Sign(SignedReleases.Manifest("0.1.0.148")), releases.Keys, "windows");
                Checks.Equal("0.1.0.148", manifest.Version.Text, "version");
                Checks.Equal(new DateTime(2026, 12, 24, 22, 0, 0, DateTimeKind.Utc), manifest.PublishedAt.ToUniversalTime(), "published");
                Checks.Equal("installer.exe", manifest.Installer.File, "file");
                Checks.Equal(1234L, manifest.Installer.Bytes, "bytes");
            });
            Checks.Add("the installer is the one for this system", () =>
            {
                using var releases = new SignedReleases();
                Checks.Refused(() => Releases.Verify(releases.Sign(SignedReleases.Manifest("0.1.0.148", system: "macos")), releases.Keys, "windows"), "a release with only a macOS installer");
            });
            Checks.Add("a key this computer does not pin is refused", () =>
            {
                using var releases = new SignedReleases();
                Checks.Refused(() => Releases.Verify(releases.Sign(SignedReleases.Manifest("0.1.0.148"), "cad-release-9"), releases.Keys, "windows"), "an unknown keyId");
                Checks.Refused(() => Releases.Verify(releases.Sign(SignedReleases.Manifest("0.1.0.148")), Releases.Pinned, "windows"), "a key other than the production one");
            });
            Checks.Add("a release signed by another key under a pinned keyId is refused", () =>
            {
                using var signer = new SignedReleases();
                using var other = new SignedReleases();
                Checks.Refused(() => Releases.Verify(signer.Sign(SignedReleases.Manifest("0.1.0.148")), other.Keys, "windows"), "another key's signature");
            });
            Checks.Add("a changed payload no longer holds", () =>
            {
                using var releases = new SignedReleases();
                Envelope signed = releases.Sign(SignedReleases.Manifest("0.1.0.148"));
                byte[] payload = Convert.FromBase64String(signed.Payload!);
                payload[payload.Length / 2] ^= 1;
                signed.Payload = Convert.ToBase64String(payload);
                Checks.Refused(() => Releases.Verify(signed, releases.Keys, "windows"), "a tampered payload");
            });
            Checks.Add("a signature not in the r||s form is refused", () =>
            {
                using var releases = new SignedReleases();
                Envelope signed = releases.Sign(SignedReleases.Manifest("0.1.0.148"));
                signed.Signature = Convert.ToBase64String(Convert.FromBase64String(signed.Signature!).Concat(new byte[] { 0 }).ToArray());
                Checks.Refused(() => Releases.Verify(signed, releases.Keys, "windows"), "a 65-byte signature");
                signed.Signature = "not base64!";
                Checks.Refused(() => Releases.Verify(signed, releases.Keys, "windows"), "a signature that is not base64");
                signed.Signature = null;
                Checks.Refused(() => Releases.Verify(signed, releases.Keys, "windows"), "no signature");
            });
            Checks.Add("a signed manifest is still checked field by field", () =>
            {
                using var releases = new SignedReleases();
                string[] wrong =
                {
                    SignedReleases.Manifest("0.1.0.148", schema: 2),
                    SignedReleases.Manifest("0.1.x"),
                    SignedReleases.Manifest(""),
                    SignedReleases.Manifest("0.1.0.148", publishedAt: "2026-12-24"),
                    SignedReleases.Manifest("0.1.0.148", publishedAt: "2026-12-24T22:00:00+01:00"),
                    SignedReleases.Manifest("0.1.0.148", file: "../installer.exe"),
                    SignedReleases.Manifest("0.1.0.148", file: "C:installer.exe"),
                    SignedReleases.Manifest("0.1.0.148", file: "sub\\\\installer.exe"),
                    SignedReleases.Manifest("0.1.0.148", file: ".."),
                    SignedReleases.Manifest("0.1.0.148", sha256: "abc"),
                    SignedReleases.Manifest("0.1.0.148", sha256: new string('g', 64)),
                    SignedReleases.Manifest("0.1.0.148", bytes: 0),
                    SignedReleases.Manifest("0.1.0.148", bytes: (2L << 30) + 1),
                    "[]",
                    "{\"schema\":1",
                };
                foreach (string manifest in wrong)
                    Checks.Refused(() => Releases.Verify(releases.Sign(manifest), releases.Keys, "windows"), manifest);
            });
            Checks.Add("a checksum in capitals counts in small letters", () =>
            {
                using var releases = new SignedReleases();
                Manifest manifest = Releases.Verify(releases.Sign(SignedReleases.Manifest("0.1.0.148", sha256: SignedReleases.Sha.ToUpperInvariant())), releases.Keys, "windows");
                Checks.Equal(SignedReleases.Sha, manifest.Installer.Sha256, "sha256");
            });
            Checks.Add("the pinned keys are the contract's", () =>
            {
                using JsonDocument contract = JsonDocument.Parse(File.ReadAllText(Path.Combine(Checks.Repository, "contracts", "cad-machine-update.json")));
                var keys = contract.RootElement.GetProperty("releaseKeys").EnumerateObject().ToDictionary(one => one.Name, one => one.Value.GetString());
                Checks.That(keys.ContainsKey("cad-release-1"), "the contract pins cad-release-1");
                foreach (var pinned in Releases.Pinned.Where(one => keys.ContainsKey(one.Key)))
                    Checks.Equal(keys[pinned.Key], Convert.ToBase64String(pinned.Value), pinned.Key);
                Checks.That(keys.Keys.All(Releases.Pinned.ContainsKey), "every key of the contract is pinned");
            });
            Checks.Add("a pinned key that is not P-256 is refused", () =>
                Checks.Refused(() => Releases.SignatureHolds(new byte[91], Encoding.UTF8.GetBytes("x"), new byte[64]), "a key of zeros"));
            Checks.Add("dotted versions compare part by part", () =>
            {
                Checks.That(DottedVersion.Parse("0.1.0.10")!.IsLaterThan(DottedVersion.Parse("0.1.0.9")!), "10 is later than 9");
                Checks.Equal(0, DottedVersion.Parse("0.1")!.CompareTo(DottedVersion.Parse("0.1.0.0")), "a missing part counts as 0");
                foreach (string wrong in new[] { "", "v1", "1..2", "1.", ".1", "1234567890", "1 .2", "1.2.3.4.5.6.7.8.9", "١.٢" })
                    Checks.Equal<DottedVersion?>(null, DottedVersion.Parse(wrong), "'" + wrong + "'");
            });
        }
    }
}
