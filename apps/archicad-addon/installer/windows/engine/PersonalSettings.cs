using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Reflection;

namespace PanelSetup
{
    /// <summary>Tapir's own updates are a setting of the person, so this runs as that person and not as the administrator.</summary>
    internal static class PersonalSettings
    {
        private const string Script = "set_tapir_online_checks.ps1";

        public static void Adjust()
        {
            if (Tapir.IsRecorded) Run("");
        }

        public static void Restore() => Run(" -Restore");

        private static void Run(string more)
        {
            string file = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N") + ".ps1");
            try
            {
                using (Stream source = Assembly.GetExecutingAssembly().GetManifestResourceStream(Script)!)
                using (FileStream target = File.Create(file)) source.CopyTo(target);
                var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, @"WindowsPowerShell\v1.0\powershell.exe"),
                    "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File \"" + file + "\"" + more) { UseShellExecute = false, CreateNoWindow = true };
                using (Process process = Process.Start(start)!)
                {
                    process.WaitForExit(30_000);
                    Log.Write("Tapir's online checks: " + (process.HasExited ? process.ExitCode.ToString() : "no answer"));
                }
            }
            catch (Exception error) when (error is Win32Exception || error is IOException || error is UnauthorizedAccessException)
            {
                Log.Write(error.Message);
            }
            finally
            {
                try
                {
                    File.Delete(file);
                }
                catch (IOException)
                {
                }
            }
        }
    }
}
