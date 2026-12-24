using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace PanelSetup
{
    /// <summary>The sign-in lies in the person's own credential store, which only a program of that person reaches, so this runs before the work goes to the administrator.</summary>
    internal static class OwnConnection
    {
        private const int EndingTime = 20_000;

        private static readonly Regex InstalledAddress = new Regex("\"workspaceUrl\"\\s*:\\s*\"([^\"]+)\"");

        public static void End(IEnumerable<Archicad> archicads)
        {
            Archicad? archicad = archicads.FirstOrDefault(one => File.Exists(ConnectorOf(one)));
            if (archicad == null) return;
            string? address = AddressOf(archicad);
            string arguments = address == null ? "disconnect" : "disconnect --workspace \"" + address + "\"";
            try
            {
                using (Process process = Process.Start(new ProcessStartInfo(ConnectorOf(archicad), arguments) { UseShellExecute = false, CreateNoWindow = true })!)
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

        private static string ConnectorOf(Archicad archicad) => Path.Combine(archicad.Panel, "cad-connector", "cad-connector.exe");

        private static string? AddressOf(Archicad archicad)
        {
            try
            {
                Match found = InstalledAddress.Match(File.ReadAllText(archicad.PanelSettings));
                return found.Success && Options.IsWorkspaceAddress(found.Groups[1].Value) ? found.Groups[1].Value : null;
            }
            catch (Exception error) when (error is IOException || error is UnauthorizedAccessException)
            {
                return null;
            }
        }
    }
}
