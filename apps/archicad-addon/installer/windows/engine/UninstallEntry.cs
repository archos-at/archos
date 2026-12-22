using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Microsoft.Win32;

namespace PanelSetup
{
    /// <summary>What this program remembers on the computer: its line in the list of installed apps, and where it put things.</summary>
    internal static class UninstallEntry
    {
        private const string Own = @"Software\WorkspacePanel";
        private const string Line = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{5C0F6B0E-92B7-4B52-8E0F-3A9D1B7E4C26}_is1";

        public static string Folder => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Facts.Title);
        public static string Remover => Path.Combine(Folder, "remove.exe");

        public static string? InstalledVersion
        {
            get
            {
                using (RegistryKey machine = Machine())
                using (RegistryKey? line = machine.OpenSubKey(Line)) return line?.GetValue("DisplayVersion") as string;
            }
        }

        public static bool IsInstalled => InstalledVersion != null;

        public static void Write(long bytes, IEnumerable<Archicad> archicads)
        {
            using (RegistryKey machine = Machine())
            {
                machine.DeleteSubKeyTree(Line, false);
                using (RegistryKey line = machine.CreateSubKey(Line))
                {
                    line.SetValue("DisplayName", Facts.Title);
                    line.SetValue("DisplayVersion", Facts.Version);
                    line.SetValue("Publisher", Facts.ProductName);
                    line.SetValue("DisplayIcon", Remover);
                    line.SetValue("InstallLocation", Folder + "\\");
                    line.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                    line.SetValue("UninstallString", "\"" + Remover + "\"");
                    line.SetValue("QuietUninstallString", "\"" + Remover + "\" /VERYSILENT");
                    line.SetValue("EstimatedSize", (int)(bytes / 1024), RegistryValueKind.DWord);
                    line.SetValue("NoModify", 1, RegistryValueKind.DWord);
                    line.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                }
            }
            foreach (Archicad archicad in archicads) Remember("Places", archicad.Folder, archicad.Version.ToString());
        }

        public static IEnumerable<string> Places() => All("Places").Keys;

        /// <summary>Takes back <see cref="Write"/> after a first installation that did not succeed.</summary>
        public static Action Keep()
        {
            Dictionary<string, object> values;
            using (RegistryKey machine = Machine())
            using (RegistryKey? line = machine.OpenSubKey(Line))
                values = line?.GetValueNames().ToDictionary(one => one, one => line.GetValue(one)) ?? new Dictionary<string, object>();
            return () =>
            {
                using (RegistryKey machine = Machine())
                {
                    machine.DeleteSubKeyTree(Line, false);
                    if (values.Count > 0)
                    {
                        using (RegistryKey line = machine.CreateSubKey(Line))
                            foreach (KeyValuePair<string, object> one in values) line.SetValue(one.Key, one.Value);
                    }
                    else
                    {
                        machine.DeleteSubKeyTree(Own, false);
                    }
                }
            };
        }

        public static void Delete()
        {
            using (RegistryKey machine = Machine())
            {
                machine.DeleteSubKeyTree(Own, false);
                machine.DeleteSubKeyTree(Line, false);
            }
        }

        public static void Remember(string list, string name, string value)
        {
            using (RegistryKey machine = Machine())
            using (RegistryKey key = machine.CreateSubKey(Own + "\\" + list)) key.SetValue(name, value);
        }

        public static void Forget(string list, string name)
        {
            using (RegistryKey machine = Machine())
            using (RegistryKey? key = machine.OpenSubKey(Own + "\\" + list, true)) key?.DeleteValue(name, false);
        }

        public static Dictionary<string, string> All(string list)
        {
            using (RegistryKey machine = Machine())
            using (RegistryKey? key = machine.OpenSubKey(Own + "\\" + list))
                return key?.GetValueNames().ToDictionary(one => one, one => key.GetValue(one) as string ?? "", StringComparer.OrdinalIgnoreCase)
                    ?? new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        }

        private static RegistryKey Machine() => RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64);
    }
}
