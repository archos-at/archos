using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;

namespace PanelSetup
{
    /// <summary>Why a release could not be taken, as the short code the office sees.</summary>
    internal sealed class NotTaken : Exception
    {
        public NotTaken(string reason, string detail) : base(detail)
        {
            Reason = reason;
        }

        public string Reason { get; }
    }

    /// <summary>
    /// Fetches an installer over https only, without sending any credential of the computer, into the folder nobody but
    /// SYSTEM and the administrators writes, and keeps it only when its size and sha256 are the signed manifest's.
    /// </summary>
    internal static class Download
    {
        private const int Redirects = 5;
        private const int Patience = 120_000;
        private const SecurityProtocolType Tls13 = (SecurityProtocolType)12288;

        /// <summary>Where a verified installer of this release lies, fetched before or now.</summary>
        public static string Fetch(Uri address, Artifact expected, string folder)
        {
            string kept = Path.Combine(folder, expected.Sha256 + ".exe");
            if (File.Exists(kept) && Matches(kept, expected)) return kept;
            string partial = Path.Combine(folder, Guid.NewGuid().ToString("N") + ".partial");
            try
            {
                using (HttpWebResponse response = Follow(address))
                using (Stream source = response.GetResponseStream())
                using (var target = new FileStream(partial, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    Copy(source, target, expected);
                if (!Matches(partial, expected)) throw new NotTaken("checksum", "the installer is not the one the release names");
                if (File.Exists(kept)) File.Delete(kept);
                File.Move(partial, kept);
                return kept;
            }
            catch (WebException error)
            {
                throw new NotTaken("download", error.Status + " " + error.Message);
            }
            catch (IOException error)
            {
                throw new NotTaken("download", error.Message);
            }
            finally
            {
                if (File.Exists(partial)) File.Delete(partial);
            }
        }

        /// <summary>Everything in the folder but the installer still wanted.</summary>
        public static void Clean(string folder, string? wanted)
        {
            foreach (string file in Directory.GetFiles(folder).Where(one => !string.Equals(one, wanted, StringComparison.OrdinalIgnoreCase)))
            {
                try
                {
                    File.Delete(file);
                }
                catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
                {
                    Log.Write("Stays for now: " + file + ": " + error.Message);
                }
            }
        }

        public static bool Matches(string file, Artifact expected)
        {
            using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (var algorithm = SHA256.Create())
                return stream.Length == expected.Bytes && Hex(algorithm.ComputeHash(stream)) == expected.Sha256;
        }

        // nosemgrep: csharp.lang.security.ssrf.web-request.ssrf
        private static HttpWebResponse Follow(Uri address)
        {
            try
            {
                ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | Tls13;
            }
            catch (NotSupportedException)
            {
                ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            }
            for (int hop = 0; hop <= Redirects; hop++)
            {
                if (address.Scheme != Uri.UriSchemeHttps) throw new NotTaken("download", "not https: " + address.Scheme);
                var request = (HttpWebRequest)WebRequest.Create(address);
                request.AllowAutoRedirect = false;
                request.UseDefaultCredentials = false;
                request.Credentials = null;
                request.PreAuthenticate = false;
                request.Timeout = Patience;
                request.ReadWriteTimeout = Patience;
                request.UserAgent = "WorkspacePanelUpdater/" + Facts.Version;
                var response = (HttpWebResponse)request.GetResponse();
                int status = (int)response.StatusCode;
                if (status < 300 || status > 399)
                {
                    if (status == 200) return response;
                    response.Dispose();
                    throw new NotTaken("download", "the answer was " + status);
                }
                string? next = response.Headers[HttpResponseHeader.Location];
                response.Dispose();
                if (next == null || !Uri.TryCreate(address, next, out Uri? moved)) throw new NotTaken("download", "a redirect without an address");
                address = moved;
            }
            throw new NotTaken("download", "too many redirects");
        }

        private static void Copy(Stream source, Stream target, Artifact expected)
        {
            var buffer = new byte[1 << 17];
            long total = 0;
            for (int count; (count = source.Read(buffer, 0, buffer.Length)) > 0;)
            {
                total += count;
                if (total > expected.Bytes) throw new NotTaken("size", "the installer is larger than the release says");
                target.Write(buffer, 0, count);
            }
            if (total != expected.Bytes) throw new NotTaken("size", "the installer is " + total + " bytes, the release says " + expected.Bytes);
            target.Flush();
        }

        private static string Hex(byte[] bytes) => BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant();
    }
}
