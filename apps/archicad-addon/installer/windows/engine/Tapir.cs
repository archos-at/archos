using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Microsoft.Win32;

namespace PanelSetup
{
    /// <summary>
    /// The open-source add-on that carries the connection. One that was there first belongs to the person: it is left alone,
    /// or, where they agreed to renew an old one, kept aside and put back on removal.
    /// </summary>
    internal static class Tapir
    {
        private const string Profiles = @"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList";
        private const string Installed = "Tapir";
        private const string Replaced = "ReplacedTapir";

        private static string KeptFolder => Path.Combine(UninstallEntry.Folder, "kept");

        public static bool IsRecorded => UninstallEntry.All(Installed).Count > 0;

        public static string PayloadName(int version) => "tapir/TapirAddOn_AC" + version + "_Win.apx";

        public static string OwnPath(Archicad archicad) => Path.Combine(archicad.AddOns, "Tapir", "TapirAddOn_AC" + archicad.Version + "_Win.apx");

        public static IReadOnlyList<string> Foreign(Archicad archicad) =>
            In(archicad.AddOns).Concat(OfPeople(archicad.Version)).Where(one => !IsOwn(one)).ToArray();

        public static bool IsTooOld(string path) => MajorVersion(path) < Facts.TapirMajor;

        public static bool IsTooNew(string path) => MajorVersion(path) > Facts.TapirMajor;

        /// <summary>Where the version brought along has to go for this Archicad.</summary>
        public static IReadOnlyList<string> Targets(Archicad archicad, bool renew)
        {
            IReadOnlyList<string> foreign = Foreign(archicad);
            foreach (string path in foreign) Log.Write("Tapir was there first: " + path);
            string[] own = In(archicad.AddOns).Where(IsOwn).ToArray();
            string[] old = renew ? foreign.Where(IsTooOld).ToArray() : Array.Empty<string>();
            string[] renewedBefore = OfPeople(archicad.Version).Where(IsOwn).ToArray();
            if (foreign.Count + own.Length + renewedBefore.Length == 0) return new[] { OwnPath(archicad) };
            return own.Concat(renewedBefore).Concat(old).ToArray();
        }

        /// <summary>Remembers before it writes, so that nothing is left unaccounted for after a power cut.</summary>
        public static Action Put(string finished, string target)
        {
            string fingerprint = Disk.Fingerprint(finished);
            string? before = File.Exists(target) ? Disk.Fingerprint(target) : null;
            if (before == fingerprint && IsOwn(target))
            {
                File.Delete(finished);
                return () => { };
            }
            bool wasOwn = before != null && IsOwn(target);
            string? kept = null;
            if (before != null)
            {
                kept = Path.Combine(KeptFolder, before + ".apx");
                Directory.CreateDirectory(KeptFolder);
                Disk.Patiently(() => File.Copy(target, kept, true));
                if (!wasOwn) UninstallEntry.Remember(Replaced, target, kept);
            }
            UninstallEntry.Remember(Installed, target, wasOwn ? fingerprint + "," + before : fingerprint);
            Disk.PutInPlace(finished, target);
            UninstallEntry.Remember(Installed, target, fingerprint);
            Log.Write("Tapir is in place: " + target);
            return () =>
            {
                if (kept != null) Disk.PutInPlace(kept, target);
                else File.Delete(target);
                Disk.DeleteIfEmpty(Path.GetDirectoryName(target));
                if (wasOwn) UninstallEntry.Remember(Installed, target, before!);
                else UninstallEntry.Forget(Installed, target);
                if (!wasOwn) UninstallEntry.Forget(Replaced, target);
            };
        }

        public static void DropUnneeded()
        {
            if (!Directory.Exists(KeptFolder)) return;
            ICollection<string> needed = UninstallEntry.All(Replaced).Values;
            foreach (string file in Directory.GetFiles(KeptFolder).Where(one => !needed.Contains(one, StringComparer.OrdinalIgnoreCase))) File.Delete(file);
            Disk.DeleteIfEmpty(KeptFolder);
        }

        public static void Remove()
        {
            Dictionary<string, string> replaced = UninstallEntry.All(Replaced);
            foreach (string path in UninstallEntry.All(Installed).Keys)
            {
                if (!File.Exists(path)) continue;
                if (!IsOwn(path))
                {
                    Log.Write("Changed since it was installed, so it stays: " + path);
                }
                else if (replaced.TryGetValue(path, out string kept) && File.Exists(kept))
                {
                    Log.Write("Putting back the Tapir that was there first: " + path);
                    string beside = path + ".back";
                    Disk.Patiently(() => File.Copy(kept, beside, true));
                    Disk.PutInPlace(beside, path);
                }
                else
                {
                    Log.Write("Removing the Tapir installed by this setup: " + path);
                    Disk.Patiently(() => File.Delete(path));
                    Disk.DeleteIfEmpty(Path.GetDirectoryName(path));
                }
            }
        }

        private static bool IsOwn(string path) =>
            UninstallEntry.All(Installed).TryGetValue(path, out string fingerprints) &&
            fingerprints.Split(',').Contains(Disk.Fingerprint(path), StringComparer.OrdinalIgnoreCase);

        private static int MajorVersion(string path) => FileVersionInfo.GetVersionInfo(path).FileMajorPart;

        private static IEnumerable<string> In(string folder)
        {
            try
            {
                return Directory.GetFiles(folder, "TapirAddOn*.apx", SearchOption.AllDirectories);
            }
            catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
            {
                Log.Write(error.Message);
                return Array.Empty<string>();
            }
        }

        private static IEnumerable<string> OfPeople(int version)
        {
            var found = new List<string>();
            using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
            using (RegistryKey? profiles = machine.OpenSubKey(Profiles))
                foreach (string name in profiles?.GetSubKeyNames() ?? Array.Empty<string>())
                    using (RegistryKey? profile = profiles!.OpenSubKey(name))
                        if (profile?.GetValue("ProfileImagePath") is string home)
                        {
                            string path = Path.Combine(home, @"AppData\Local\Tapir\AC" + version, "TapirAddOn_AC" + version + "_Win.apx");
                            if (File.Exists(path)) found.Add(path);
                        }
            return found.Distinct(StringComparer.OrdinalIgnoreCase);
        }
    }
}
