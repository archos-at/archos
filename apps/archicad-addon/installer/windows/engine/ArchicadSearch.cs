using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace PanelSetup
{
    /// <summary>Every Archicad of this computer: from Windows, from its own registry keys, from the usual folders, and one that is open right now.</summary>
    internal sealed class ArchicadSearch
    {
        private const string Uninstall = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";
        private static readonly string[] VendorKeys = { @"SOFTWARE\GRAPHISOFT", @"SOFTWARE\GRAPHISOFT SE" };
        private static readonly string[] AddOnsNames =
        {
            "Add-Ons", "Extensões", "Doplnky ArchiCADu", "ArchiCAD-laajennukset", "Extensions", "Kiegészítök", "Kiegészítők",
            "애드온", "Dodatki", "Расширения ArchiCAD", "Extensiones ArchiCAD", "Add-On'lar",
        };

        private readonly List<Archicad> supported = new List<Archicad>();
        private readonly List<int> unsupported = new List<int>();
        private readonly Editions editions = new Editions();
        private readonly List<KeyValuePair<int, string>> found = new List<KeyValuePair<int, string>>();
        private readonly HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        /// <summary>The newest first.</summary>
        public IReadOnlyList<Archicad> Supported => supported;

        public IReadOnlyList<int> Unsupported => unsupported;

        public static ArchicadSearch? Last { get; private set; }

        /// <summary>Of the newest Archicad that says so, one that fits before one that does not.</summary>
        public string? Edition { get; private set; }

        public static ArchicadSearch Run()
        {
            var search = new ArchicadSearch();
            search.LookInUninstallList();
            foreach (string key in VendorKeys) search.LookInKey(key, 4);
            search.LookInProgramFolders();
            foreach (string folder in UninstallEntry.Places()) search.Add(Path.GetFileName(folder), folder);
            foreach (string program in RunningPrograms.Paths().Where(IsArchicadProgram))
                search.Add(Path.GetFileName(Path.GetDirectoryName(program)), Path.GetDirectoryName(program));
            search.supported.Sort((a, b) => b.Version.CompareTo(a.Version));
            search.unsupported.Sort((a, b) => b.CompareTo(a));
            search.editions.LearnFromPerson(VendorKeys);
            search.Edition = search.found
                .OrderByDescending(one => search.supported.Any(fitting => fitting.Folder == one.Value))
                .ThenByDescending(one => one.Key)
                .Select(one => search.editions.Of(one.Value, one.Key))
                .FirstOrDefault(one => one != null);
            Log.Write("Language of Archicad: " + (search.Edition ?? "not known"));
            return Last = search;
        }

        public static bool IsArchicadProgram(string path) => string.Equals(Path.GetFileName(path), "Archicad.exe", StringComparison.OrdinalIgnoreCase);

        /// <summary>Archicad itself or the program that shows its start page.</summary>
        public static bool BelongsToArchicad(string path) => IsArchicadProgram(path) || string.Equals(Path.GetFileName(path), "Archicad Starter.exe", StringComparison.OrdinalIgnoreCase);

        private void Add(string name, string given)
        {
            string folder = Clean(given);
            string program;
            try
            {
                program = Path.Combine(folder, "Archicad.exe");
                if (folder.Length < 3 || !File.Exists(program) || !seen.Add(folder)) return;
            }
            catch (ArgumentException)
            {
                return;
            }
            int version = VersionIn(name) ?? VersionIn(Path.GetFileName(folder)) ?? FileVersionInfo.GetVersionInfo(program).FileMajorPart;
            if (version > 0) found.Add(new KeyValuePair<int, string>(version, folder));
            if (version < Facts.FirstArchicad || version > Facts.LastArchicad)
            {
                Log.Write("Not supported, Archicad " + version + ": " + folder);
                if (version > 0) unsupported.Add(version);
                return;
            }
            string? addOns = AddOnsFolderIn(folder);
            if (addOns == null)
            {
                Log.Write("No Add-Ons folder in " + folder);
                return;
            }
            Log.Write("Found Archicad " + version + ": " + addOns);
            supported.Add(new Archicad(version, folder, addOns));
        }

        private static string Clean(string folder) => folder.Trim().Trim('"').Replace('/', '\\').TrimEnd('\\');

        private static int? VersionIn(string name)
        {
            Match match = Regex.Match(name, @"archicad *([0-9]{1,4})", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
            return match.Success ? int.Parse(match.Groups[1].Value) : (int?)null;
        }

        private static string? AddOnsFolderIn(string folder)
        {
            string[] inner = Disk.FoldersIn(folder).Where(one => !one.EndsWith("WorkspacePanel.setup", StringComparison.OrdinalIgnoreCase)).ToArray();
            string? named = inner.FirstOrDefault(one => AddOnsNames.Contains(Path.GetFileName(one), StringComparer.OrdinalIgnoreCase));
            for (int depth = 0; named == null && depth <= 2; depth++) named = inner.FirstOrDefault(one => HoldsMarker(one, depth));
            return named;
        }

        private static bool HoldsMarker(string folder, int depth) =>
            File.Exists(Path.Combine(folder, "XReadCfg.txt")) || (depth > 0 && Disk.FoldersIn(folder).Any(one => HoldsMarker(one, depth - 1)));

        private void LookInUninstallList()
        {
            using (RegistryKey? list = Machine().OpenSubKey(Uninstall))
            {
                foreach (string name in list?.GetSubKeyNames() ?? Array.Empty<string>())
                    using (RegistryKey? entry = list!.OpenSubKey(name))
                    {
                        if (entry?.GetValue("DisplayName") is string title && entry.GetValue("InstallLocation") is string folder &&
                            title.IndexOf("archicad", StringComparison.OrdinalIgnoreCase) >= 0)
                        {
                            editions.Learn(name, Clean(folder));
                            editions.Learn(title, Clean(folder));
                            Add(title, folder);
                        }
                    }
            }
        }

        private void LookInKey(string path, int depth)
        {
            using (RegistryKey? key = Machine().OpenSubKey(path))
            {
                if (key == null) return;
                editions.Learn(path);
                foreach (string name in key.GetValueNames())
                    if (key.GetValue(name) is string value && value.Contains(@":\"))
                    {
                        editions.Learn(path, Clean(value));
                        Add(Path.GetFileName(value.Trim('"', ' ', '\\')), value);
                    }
                if (depth > 0)
                    foreach (string name in key.GetSubKeyNames()) LookInKey(path + "\\" + name, depth - 1);
            }
        }

        private void LookInProgramFolders()
        {
            var roots = new List<string> { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) };
            foreach (DriveInfo drive in DriveInfo.GetDrives().Where(one => one.DriveType == DriveType.Fixed && one.IsReady))
            {
                roots.Add(drive.Name);
                roots.Add(Path.Combine(drive.Name, "Program Files"));
            }
            foreach (string vendor in roots.Distinct(StringComparer.OrdinalIgnoreCase).SelectMany(Disk.FoldersIn))
                if (Path.GetFileName(vendor).StartsWith("graphisoft", StringComparison.OrdinalIgnoreCase))
                    foreach (string folder in Disk.FoldersIn(vendor)) Add(Path.GetFileName(folder), folder);
        }

        private static RegistryKey Machine() => RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
    }
}
