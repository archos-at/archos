using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.AccessControl;
using System.Threading;

namespace PanelSetup
{
    /// <summary>What the installer's exit code means for the office: an outcome and its reason, or nothing when it is to be tried again later.</summary>
    internal sealed class Ended
    {
        public const int TryLater = 1618;
        public const int TimedOut = -1;

        private Ended(string? outcome, string? reason)
        {
            Outcome = outcome;
            Reason = reason;
        }

        public string? Outcome { get; }
        public string? Reason { get; }

        public static Ended Of(int code, bool versionInstalled)
        {
            switch (code)
            {
                case 0 when versionInstalled: return new Ended("installed", null);
                case 20 when versionInstalled: return new Ended("installed", "tapir_unsuitable");
                case 0:
                case 20: return new Ended("failed", "not_installed");
                case TryLater: return new Ended(null, null);
                case TimedOut: return new Ended("failed", "timeout");
                case 4: return new Ended("rolled_back", "installer");
                case 6: return new Ended("rolled_back", "file_in_use");
                case 9: return new Ended("failed", "disk_full");
                case 7: return new Ended("failed", "no_archicad");
                default: return new Ended("failed", "installer");
            }
        }
    }

    /// <summary>The installer itself, quiet and as an update, only while no Archicad and no other setup runs.</summary>
    internal static class InstallerRun
    {
        public const string Arguments = "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /UPDATE";
        private const string SetupBusy = @"Global\WorkspacePanelSetup";
        private static readonly string[] ArchicadPrograms = { "Archicad", "Archicad Starter" };
        private static readonly TimeSpan Longest = TimeSpan.FromHours(1);

        /// <summary>Waits up to <paramref name="grace"/> for Archicad to close: the connector starts the updater the moment it leaves, before Archicad has quite gone.</summary>
        public static bool WaitUntilFree(TimeSpan grace)
        {
            for (DateTime until = DateTime.UtcNow + grace; ; Thread.Sleep(5000))
            {
                string? busy = WhatIsBusy();
                if (busy == null) return true;
                if (DateTime.UtcNow >= until)
                {
                    Log.Write(busy + ", so the update waits");
                    return false;
                }
            }
        }

        /// <summary>The exit code; the file stays held, so nothing can change it between its check and its start.</summary>
        public static int Run(string installer, FileStream held, string log)
        {
            var start = new ProcessStartInfo(installer, Arguments + " \"/LOG=" + log + "\"")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WorkingDirectory = Path.GetDirectoryName(installer),
            };
            using (held)
            using (Process process = Process.Start(start)!)
            {
                if (process.WaitForExit((int)Longest.TotalMilliseconds)) return process.ExitCode;
                Log.Write("The installer did not end within " + Longest + "; it is left to finish");
                return Ended.TimedOut;
            }
        }

        private static string? WhatIsBusy()
        {
            Process[] open = ArchicadPrograms.SelectMany(Process.GetProcessesByName).ToArray();
            foreach (Process one in open) one.Dispose();
            if (open.Length > 0) return "Archicad is open";
#if NETFRAMEWORK
            bool setupRuns = Mutex.TryOpenExisting(SetupBusy, MutexRights.Synchronize, out Mutex? setup);
#else
            bool setupRuns = Mutex.TryOpenExisting(SetupBusy, out Mutex? setup);
#endif
            setup?.Dispose();
            return setupRuns ? "Another setup runs" : null;
        }
    }
}
