using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace PanelSetup
{
    /// <summary>The sign-in lies in the person's own credential store, which only a program of that person reaches, so the person's process runs this when the administrator's removal goes ahead.</summary>
    internal static class OwnConnection
    {
        private const int EndingTime = 20_000;

        private static readonly Regex InstalledAddress = new Regex("\"workspaceUrl\"\\s*:\\s*\"([^\"]+)\"");

        /// <summary>From the add-on folder, or from where the removal has set it aside.</summary>
        public static void End(IEnumerable<Archicad> archicads)
        {
            if (Worker.IsSystem)
            {
                Log.Write("Run as SYSTEM, which holds no person's sign-in: each connection ends when the office ends it");
                return;
            }
            string? panel = archicads.SelectMany(one => new[] { one.Panel, one.Previous }).FirstOrDefault(folder => File.Exists(ConnectorIn(folder)));
            if (panel == null) return;
            string? address = AddressIn(panel);
            string arguments = address == null ? "disconnect" : "disconnect --workspace \"" + address + "\"";
            try
            {
                using (Process process = Process.Start(new ProcessStartInfo(ConnectorIn(panel), arguments) { UseShellExecute = false, CreateNoWindow = true })!)
                {
                    bool ended = process.WaitForExit(EndingTime);
                    Log.Write("The connection of this person: " + (ended ? process.ExitCode.ToString() : "no answer"));
                    if (!ended) process.Kill();
                }
            }
            catch (Exception error) when (error is Win32Exception || error is InvalidOperationException)
            {
                Log.Write(error.Message);
            }
        }

        private static string ConnectorIn(string panel) => Path.Combine(panel, "cad-connector", "cad-connector.exe");

        public static string? AddressIn(string panel)
        {
            try
            {
                // nosemgrep: csharp.lang.security.filesystem.unsafe-path-combine.unsafe-path-combine
                Match found = InstalledAddress.Match(File.ReadAllText(Path.Combine(panel, "installation.json")));
                return found.Success && Options.IsWorkspaceAddress(found.Groups[1].Value) ? found.Groups[1].Value : null;
            }
            catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
            {
                return null;
            }
        }
    }
}
