using System;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;

namespace PanelSetup
{
    /// <summary>Releases as the release workflow signs them, with a key made for the checks.</summary>
    internal sealed class SignedReleases : IDisposable
    {
        public const string KeyId = "checks-1";
        private readonly ECDsa key = ECDsa.Create(ECCurve.NamedCurves.nistP256);

        public IReadOnlyDictionary<string, byte[]> Keys => new Dictionary<string, byte[]> { [KeyId] = key.ExportSubjectPublicKeyInfo() };

        public static string Manifest(string version, string system = "windows", string file = "installer.exe", string sha256 = Sha, long bytes = 1234, string publishedAt = "2026-12-24T22:00:00Z", int schema = 1) =>
            "{\"schema\":" + schema + ",\"version\":\"" + version + "\",\"commit\":\"0123abc\",\"publishedAt\":\"" + publishedAt + "\",\"addonPipe\":1,\"artifacts\":[" +
            "{\"kind\":\"connector\",\"system\":\"" + system + "\",\"file\":\"connector.zip\",\"sha256\":\"" + Sha + "\",\"bytes\":10}," +
            "{\"kind\":\"installer\",\"system\":\"" + system + "\",\"file\":\"" + file + "\",\"sha256\":\"" + sha256 + "\",\"bytes\":" + bytes + "}]}";

        public const string Sha = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";

        public Envelope Sign(string manifest, string keyId = KeyId)
        {
            byte[] payload = Encoding.UTF8.GetBytes(manifest);
            return new Envelope { KeyId = keyId, Payload = Convert.ToBase64String(payload), Signature = Convert.ToBase64String(key.SignData(payload, HashAlgorithmName.SHA256)) };
        }

        public OfferData Offer(string version, string installer = "https://downloads.example.com/installer.exe", params string[] withdrawn) =>
            new OfferData { Release = Sign(Manifest(version)), Installer = installer, Withdrawn = withdrawn };

        public void Dispose() => key.Dispose();
    }
}
