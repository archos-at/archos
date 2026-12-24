using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.Serialization;

namespace PanelSetup
{
    /// <summary>What a person's connector leaves for the computer: the release its office offers and where its installer lies.</summary>
    [DataContract]
    internal sealed class OfferData
    {
        [DataMember(Name = "release")] public Envelope? Release { get; set; }
        [DataMember(Name = "installer")] public string? Installer { get; set; }
        [DataMember(Name = "withdrawn")] public string[]? Withdrawn { get; set; }
    }

    internal sealed class Offer
    {
        public Offer(Manifest manifest, Uri installer)
        {
            Manifest = manifest;
            Installer = installer;
        }

        public Manifest Manifest { get; }
        public Uri Installer { get; }
    }

    /// <summary>
    /// The folder is open to everyone, so nothing in it is believed: an offer counts only with a release this computer can
    /// verify, later than the installed version and withdrawn by nobody, and the latest of those is taken.
    /// </summary>
    internal static class Offers
    {
        public static Offer? Best(IEnumerable<OfferData> offers, IReadOnlyDictionary<string, byte[]> keys, DottedVersion installed, string system)
        {
            OfferData[] all = offers.ToArray();
            DottedVersion[] withdrawn = all.SelectMany(one => one.Withdrawn ?? Array.Empty<string>()).Select(DottedVersion.Parse).OfType<DottedVersion>().ToArray();
            var taken = new List<Offer>();
            foreach (OfferData offer in all)
            {
                Offer? verified = Verified(offer, keys, system);
                if (verified == null) continue;
                DottedVersion version = verified.Manifest.Version;
                if (!version.IsLaterThan(installed)) Log.Write("Not later than the installed " + installed + ": " + version);
                else if (withdrawn.Any(one => one.CompareTo(version) == 0)) Log.Write("Withdrawn: " + version);
                else taken.Add(verified);
            }
            return taken.OrderByDescending(one => one.Manifest.Version).FirstOrDefault();
        }

        /// <summary>Every offer small and recent enough to be read; a link, a folder or anything else is passed over.</summary>
        public static IEnumerable<OfferData> Read(string folder, DateTime now)
        {
            FileInfo[] files;
            try
            {
                files = new DirectoryInfo(folder).GetFiles("*.json");
            }
            catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
            {
                Log.Write("No offers can be read: " + error.Message);
                yield break;
            }
            foreach (FileInfo file in files)
            {
                if ((file.Attributes & FileAttributes.ReparsePoint) != 0 || file.Length > Contract.OfferMaxBytes) continue;
                if (file.LastWriteTimeUtc < now.AddDays(-Contract.OfferFreshDays)) continue;
                OfferData? offer = Parsed(file);
                if (offer != null) yield return offer;
            }
        }

        private static OfferData? Parsed(FileInfo file)
        {
            try
            {
                using (var stream = new FileStream(file.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                {
                    var text = new byte[Contract.OfferMaxBytes];
                    int length = 0;
                    for (int count; length < text.Length && (count = stream.Read(text, length, text.Length - length)) > 0;) length += count;
                    return Json.Read<OfferData>(text.Take(length).ToArray());
                }
            }
            catch (Exception error) when (error is IOException || error is UnauthorizedAccessException || error is Untrusted)
            {
                Log.Write("Passed over " + file.Name + ": " + error.Message);
                return null;
            }
        }

        private static Offer? Verified(OfferData offer, IReadOnlyDictionary<string, byte[]> keys, string system)
        {
            if (offer.Release == null || !Uri.TryCreate(offer.Installer, UriKind.Absolute, out Uri? address) || address.Scheme != Uri.UriSchemeHttps || address.UserInfo.Length > 0)
            {
                Log.Write("An offer without a release or an https address was passed over");
                return null;
            }
            try
            {
                return new Offer(Releases.Verify(offer.Release, keys, system), address);
            }
            catch (Untrusted why)
            {
                Log.Write("A release was refused: " + why.Message);
                return null;
            }
        }
    }
}
