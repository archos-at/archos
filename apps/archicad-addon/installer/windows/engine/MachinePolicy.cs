using System;
using System.Linq;
using Microsoft.Win32;

namespace PanelSetup
{
    /// <summary>What the office's IT set for this computer (contracts/cad-machine-policy.json), read as the connector and the add-on read it: the machine before the person, setting by setting, and the defaults where it cannot be read.</summary>
    internal static class MachinePolicy
    {
        public static string Key => @"SOFTWARE\Policies\" + Facts.ProductName + @"\WorkspacePanel";

        public const string TelemetrySetting = "Telemetry";
        public static readonly string[] TelemetryValues = { "on", "errors", "off" };
        public const string TelemetryDefault = "on";

        public static string Telemetry
        {
            get
            {
                try
                {
                    return new[] { RegistryHive.LocalMachine, RegistryHive.CurrentUser }
                        .Select(place => Said(place, TelemetrySetting))
                        .FirstOrDefault(said => said is string text && TelemetryValues.Contains(text)) as string ?? TelemetryDefault;
                }
                catch (Exception error) when (error is System.Security.SecurityException || error is UnauthorizedAccessException || error is System.IO.IOException)
                {
                    Log.Write("The office's settings for this computer could not be read: " + error.GetType().Name);
                    return TelemetryDefault;
                }
            }
        }

        private static object? Said(RegistryHive place, string setting)
        {
            using (RegistryKey root = RegistryKey.OpenBaseKey(place, RegistryView.Registry64))
            using (RegistryKey? key = root.OpenSubKey(Key))
                return key?.GetValue(setting);
        }
    }
}
