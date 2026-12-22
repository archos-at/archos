using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace PanelSetup
{
    /// <summary>The language each Archicad was made for, as Graphisoft writes it: "Archicad 30.0.0 AUT R1".</summary>
    internal sealed class Editions
    {
        private const string Known =
            "AUS|AUT|BRA|CHE|CHI|CZE|DEN|FIN|FRA|GER|GRE|HUN|INT|ITA|JPN|KOR|NED|NOR|NZE|POL|POR|RUS|SPA|SWE|TAI|TUR|USA";
        private static readonly Regex Name = new Regex(@"(?i:archicad)[ _-]*([0-9]{2})(?:\.[0-9]+)*[ _-]+(" + Known + @")\b", RegexOptions.CultureInvariant);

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

        /// <summary>Null when it is not known, or when only the version tells and there are several of it.</summary>
        public string? Of(string folder, int version)
        {
            if (byFolder.TryGetValue(folder, out string edition)) return edition;
            return byVersion.TryGetValue(version, out HashSet<string> editions) && editions.Count == 1 ? editions.First() : null;
        }
    }
}
