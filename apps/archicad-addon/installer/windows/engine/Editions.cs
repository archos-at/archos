using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace PanelSetup
{
    /// <summary>The language each Archicad was made for, as Graphisoft writes it: "Archicad 30 R1 AUT", "Archicad 30.0 AUT FULL R1".</summary>
    internal sealed class Editions
    {
        private const string Known =
            "AUS|AUT|BRA|CHE|CHI|CZE|DEN|FIN|FRA|GER|GRE|HUN|INT|ITA|JPN|KOR|NED|NOR|NZE|POL|POR|RUS|SPA|SWE|TAI|TUR|USA";
        private static readonly Regex Name = new Regex(@"(?i:archicad)[ _-]*([0-9]{2})\b.*?\b(" + Known + @")\b", RegexOptions.CultureInvariant);

        /// <summary>Every Archicad has a folder of English texts, and one of its own language beside it.</summary>
        private static readonly Regex Tag = new Regex("^[a-z]{2}(-[A-Z]{2})?$", RegexOptions.CultureInvariant);

        private readonly Dictionary<string, string> byFolder = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<int, HashSet<string>> byVersion = new Dictionary<int, HashSet<string>>();

        public void Learn(string name, string? folder = null)
        {
            Match match = Name.Match(name);
            if (!match.Success) return;
            int version = int.Parse(match.Groups[1].Value);
            string edition = match.Groups[2].Value;
            if (!byVersion.TryGetValue(version, out HashSet<string> editions)) byVersion[version] = editions = new HashSet<string>();
            editions.Add(edition);
            if (folder != null) byFolder[folder] = edition;
        }

        /// <summary>Where Archicad keeps the settings of a person who has started it.</summary>
        public void LearnFromPerson(IEnumerable<string> vendorKeys)
        {
            foreach (string vendor in vendorKeys)
                using (RegistryKey? key = Registry.CurrentUser.OpenSubKey(vendor))
                    foreach (string family in key?.GetSubKeyNames() ?? Array.Empty<string>())
                        using (RegistryKey? versions = key!.OpenSubKey(family))
                            foreach (string name in versions?.GetSubKeyNames() ?? Array.Empty<string>()) Learn(name);
        }

        /// <summary>A code such as AUT, or a tag such as de-AT. Null when nothing tells, or not clearly.</summary>
        public string? Of(string folder, int version)
        {
            if (byFolder.TryGetValue(folder, out string edition)) return edition;
            string[] spoken = Disk.FoldersIn(folder).Select(Path.GetFileName).Where(one => Tag.IsMatch(one) && !one.StartsWith("en")).ToArray();
            if (spoken.Length == 1) return spoken[0];
            return byVersion.TryGetValue(version, out HashSet<string> editions) && editions.Count == 1 ? editions.First() : null;
        }
    }
}
