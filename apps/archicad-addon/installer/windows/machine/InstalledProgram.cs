using Microsoft.Win32;

namespace PanelSetup
{
    /// <summary>The version in the list of installed apps: what this computer runs, whoever installed it.</summary>
    internal static class InstalledProgram
    {
        public const string Line = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{5C0F6B0E-92B7-4B52-8E0F-3A9D1B7E4C26}_is1";

        public static string? Version
        {
            get
            {
                using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry64))
                using (RegistryKey? line = machine.OpenSubKey(Line)) return line?.GetValue("DisplayVersion") as string;
            }
        }
    }
}
