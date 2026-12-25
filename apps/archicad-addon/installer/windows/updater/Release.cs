using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.Serialization;
using System.Runtime.Serialization.Json;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace PanelSetup
{
    [DataContract]
    internal sealed class Envelope
    {
        [DataMember(Name = "keyId")] public string? KeyId { get; set; }
        [DataMember(Name = "payload")] public string? Payload { get; set; }
        [DataMember(Name = "signature")] public string? Signature { get; set; }
    }

    [DataContract]
    internal sealed class ManifestData
    {
        [DataMember(Name = "schema")] public int Schema { get; set; }
        [DataMember(Name = "version")] public string? Version { get; set; }
        [DataMember(Name = "publishedAt")] public string? PublishedAt { get; set; }
        [DataMember(Name = "artifacts")] public ArtifactData[]? Artifacts { get; set; }
    }

    [DataContract]
    internal sealed class ArtifactData
    {
        [DataMember(Name = "kind")] public string? Kind { get; set; }
        [DataMember(Name = "system")] public string? System { get; set; }
        [DataMember(Name = "file")] public string? File { get; set; }
        [DataMember(Name = "sha256")] public string? Sha256 { get; set; }
        [DataMember(Name = "bytes")] public long Bytes { get; set; }
    }

    /// <summary>The file of a release as its signed manifest names it.</summary>
    internal sealed class Artifact
    {
        public Artifact(string file, string sha256, long bytes)
        {
            File = file;
            Sha256 = sha256;
            Bytes = bytes;
        }

        public string File { get; }
        public string Sha256 { get; }
        public long Bytes { get; }
    }

    /// <summary>What a release says of itself, once its signature holds.</summary>
    internal sealed class Manifest
    {
        public Manifest(DottedVersion version, DateTime publishedAt, Artifact installer)
        {
            Version = version;
            PublishedAt = publishedAt;
            Installer = installer;
        }

        public DottedVersion Version { get; }
        public DateTime PublishedAt { get; }
        public Artifact Installer { get; }
    }

    internal sealed class Untrusted : Exception
    {
        public Untrusted(string why) : base(why)
        {
        }
    }

    /// <summary>
    /// The signed release: an ECDSA P-256 signature over exactly the payload's bytes, in the IEEE P1363 form r||s that
    /// Windows' own cryptography verifies as it is, by a key pinned in this program.
    /// </summary>
    internal static class Releases
    {
        private const int Schema = 1;
        private const long Largest = 2L << 30;
        private static readonly byte[] PointPrefix = Convert.FromBase64String("MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE");
        private static readonly Regex Hex = new Regex("^[0-9a-fA-F]{64}$", RegexOptions.CultureInvariant);
        private static readonly Regex Instant = new Regex(@"^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,7})?Z$", RegexOptions.CultureInvariant);

        public static IReadOnlyDictionary<string, byte[]> Pinned =>
            Contract.ReleaseKeyIds.Zip(Contract.ReleaseKeys, (id, key) => new KeyValuePair<string, byte[]>(id, Convert.FromBase64String(key)))
                .ToDictionary(one => one.Key, one => one.Value, StringComparer.Ordinal);

        /// <summary>The manifest, with the installer for <paramref name="system"/>; throws <see cref="Untrusted"/> for anything else.</summary>
        public static Manifest Verify(Envelope envelope, IReadOnlyDictionary<string, byte[]> keys, string system)
        {
            byte[] key = envelope.KeyId != null && keys.TryGetValue(envelope.KeyId, out byte[]? pinned) && pinned != null
                ? pinned
                : throw new Untrusted("signed with a key this computer does not know");
            byte[] payload = Base64(envelope.Payload);
            byte[] signature = Base64(envelope.Signature);
            if (signature.Length != 64 || !SignatureHolds(key, payload, signature)) throw new Untrusted("the signature does not hold");
            ManifestData said = Json.Read<ManifestData>(payload) ?? throw new Untrusted("no manifest");
            if (said.Schema != Schema) throw new Untrusted("schema " + said.Schema);
            DottedVersion version = DottedVersion.Parse(said.Version) ?? throw new Untrusted("not a version: " + said.Version);
            if (said.PublishedAt == null || !Instant.IsMatch(said.PublishedAt)) throw new Untrusted("no time of publication");
            DateTime published = DateTime.Parse(said.PublishedAt, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal);
            ArtifactData? installer = (said.Artifacts ?? Array.Empty<ArtifactData>()).FirstOrDefault(one => one != null && one.Kind == "installer" && one.System == system);
            if (installer == null) throw new Untrusted("no installer for " + system);
            return new Manifest(version, published, new Artifact(BareName(installer.File), Checksum(installer.Sha256), Size(installer.Bytes)));
        }

        public static bool SignatureHolds(byte[] subjectPublicKeyInfo, byte[] payload, byte[] signature)
        {
            if (subjectPublicKeyInfo.Length != PointPrefix.Length + 64 || !subjectPublicKeyInfo.Take(PointPrefix.Length).SequenceEqual(PointPrefix))
                throw new Untrusted("a pinned key is not an uncompressed P-256 key");
            byte[] x = subjectPublicKeyInfo.Skip(PointPrefix.Length).Take(32).ToArray();
            byte[] y = subjectPublicKeyInfo.Skip(PointPrefix.Length + 32).ToArray();
#if NETFRAMEWORK
            var blob = new byte[8 + 64];
            BitConverter.GetBytes(0x31534345).CopyTo(blob, 0);
            BitConverter.GetBytes(32).CopyTo(blob, 4);
            x.CopyTo(blob, 8);
            y.CopyTo(blob, 40);
            using (CngKey key = CngKey.Import(blob, CngKeyBlobFormat.EccPublicBlob))
            using (var algorithm = new ECDsaCng(key) { HashAlgorithm = CngAlgorithm.Sha256 })
                return algorithm.VerifyData(payload, signature);
#else
            using (ECDsa algorithm = ECDsa.Create(new ECParameters { Curve = ECCurve.NamedCurves.nistP256, Q = new ECPoint { X = x, Y = y } }))
                return algorithm.VerifyData(payload, signature, HashAlgorithmName.SHA256);
#endif
        }

        private static byte[] Base64(string? text)
        {
            try
            {
                return Convert.FromBase64String(text ?? throw new Untrusted("a part is missing"));
            }
            catch (FormatException)
            {
                throw new Untrusted("not base64");
            }
        }

        private static string BareName(string? file)
        {
            if (string.IsNullOrEmpty(file) || file!.IndexOfAny(new[] { '/', '\\', ':' }) >= 0 || file.Trim('.').Length == 0 || file.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
                throw new Untrusted("not the name of a file: " + file);
            return file;
        }

        private static string Checksum(string? sha256) =>
            sha256 != null && Hex.IsMatch(sha256) ? sha256.ToLowerInvariant() : throw new Untrusted("no sha256");

        private static long Size(long bytes) => bytes > 0 && bytes <= Largest ? bytes : throw new Untrusted("no size");
    }

    internal static class Json
    {
        public static T? Read<T>(byte[] text) where T : class
        {
            try
            {
                using (var stream = new MemoryStream(text)) return new DataContractJsonSerializer(typeof(T)).ReadObject(stream) as T;
            }
            catch (Exception error) when (error is SerializationException || error is InvalidCastException || error is System.Xml.XmlException || error is ArgumentException)
            {
                throw new Untrusted("not the expected JSON: " + error.GetType().Name);
            }
        }

        public static byte[] Write<T>(T value)
        {
            using (var stream = new MemoryStream())
            {
                new DataContractJsonSerializer(typeof(T)).WriteObject(stream, value);
                return stream.ToArray();
            }
        }
    }
}
